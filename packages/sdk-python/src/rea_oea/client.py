from __future__ import annotations

import base64
import contextvars
import functools
import inspect
import json
import math
import os
import re
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any, Callable, Dict, List, Optional, Tuple, TypeVar

F = TypeVar("F", bound=Callable[..., Any])

_CURRENT_TRACE: contextvars.ContextVar[Optional[Tuple[str, str]]] = contextvars.ContextVar(
    "rea_oea_current_trace", default=None
)
_VAR_PATTERN = re.compile(r"\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}")


def _to_otlp_attr(key: str, value: Any) -> Dict[str, Any]:
    if isinstance(value, bool):
        return {"key": key, "value": {"boolValue": value}}
    if isinstance(value, int):
        return {"key": key, "value": {"intValue": str(value)}}
    if isinstance(value, float):
        return {"key": key, "value": {"doubleValue": value}}
    return {"key": key, "value": {"stringValue": str(value)}}


@dataclass
class PromptHandle:
    name: str
    version: int
    type: str
    template: Any
    labels: List[str]
    config: Dict[str, Any]

    def compile(self, **variables: Any) -> Any:
        def _sub(text: str) -> str:
            return _VAR_PATTERN.sub(
                lambda m: str(variables[m.group(1)]) if m.group(1) in variables else m.group(0),
                text,
            )

        if isinstance(self.template, str):
            return _sub(self.template)
        if isinstance(self.template, list):
            return [
                {**msg, "content": _sub(str(msg.get("content", "")))}
                for msg in self.template
            ]
        return self.template


class ReaOeaClient:
    """Lightweight, zero-dependency OpenTelemetry-native Python SDK for REA OEA."""

    def __init__(
        self,
        base_url: str = "http://localhost:4318",
        public_key: str = "",
        secret_key: str = "",
        service_name: str = "rea-oea-python-app",
        environment: str = "production",
        prompt_cache_ttl_sec: float = 60.0,
        prompt_cache_stale_sec: float = 300.0,
        api_base_url: Optional[str] = None,
    ) -> None:
        # base_url: OTLP ingestion origin (worker :4318).
        # api_base_url: REST API origin for scores/prompts (web app :3000);
        # defaults to base_url for single-origin deployments.
        self.base_url = base_url.rstrip("/")
        self.api_base_url = (api_base_url or base_url).rstrip("/")
        creds = f"{public_key}:{secret_key}".encode("utf-8")
        self._auth_header = f"Basic {base64.b64encode(creds).decode('ascii')}"
        self.service_name = service_name
        self.environment = environment
        self.prompt_cache_ttl_sec = prompt_cache_ttl_sec
        self.prompt_cache_stale_sec = prompt_cache_stale_sec
        self._pending_spans: List[Dict[str, Any]] = []
        self._lock = threading.Lock()
        self._prompt_cache: Dict[str, Dict[str, Any]] = {}

    def _record_span(
        self,
        *,
        trace_id: str,
        span_id: str,
        parent_span_id: Optional[str],
        name: str,
        span_type: str,
        start_ns: int,
        end_ns: int,
        attributes: Dict[str, Any],
        error_msg: Optional[str] = None,
    ) -> None:
        span: Dict[str, Any] = {
            "traceId": trace_id,
            "spanId": span_id,
            "name": name,
            "kind": 1,
            "startTimeUnixNano": str(start_ns),
            "endTimeUnixNano": str(max(end_ns, start_ns + 1_000_000)),
            "attributes": [
                _to_otlp_attr("openinference.span.kind", span_type),
                _to_otlp_attr("deployment.environment", self.environment),
                *[_to_otlp_attr(k, v) for k, v in attributes.items()],
            ],
            "status": {"code": 2, "message": error_msg} if error_msg else {"code": 1},
        }
        if parent_span_id:
            span["parentSpanId"] = parent_span_id
        with self._lock:
            self._pending_spans.append(span)

    def observe(
        self,
        *,
        name: Optional[str] = None,
        span_type: str = "CHAIN",
        model: Optional[str] = None,
        session_id: Optional[str] = None,
        user_id: Optional[str] = None,
    ) -> Callable[[F], F]:
        """Decorator recording sync or async functions as OTLP spans."""

        def decorator(fn: F) -> F:
            span_name = name or fn.__name__

            if inspect.iscoroutinefunction(fn):

                @functools.wraps(fn)
                async def async_wrapper(*args: Any, **kwargs: Any) -> Any:
                    parent = _CURRENT_TRACE.get()
                    trace_id = parent[0] if parent else secrets.token_hex(16)
                    parent_span_id = parent[1] if parent else None
                    span_id = secrets.token_hex(8)
                    token = _CURRENT_TRACE.set((trace_id, span_id))
                    start_ns = time.time_ns()
                    attrs: Dict[str, Any] = {"input.value": json.dumps({"args": args, "kwargs": kwargs}, default=str)}
                    if model:
                        attrs["gen_ai.request.model"] = model
                    if session_id:
                        attrs["session.id"] = session_id
                    if user_id:
                        attrs["user.id"] = user_id
                    err_msg: Optional[str] = None
                    try:
                        result = await fn(*args, **kwargs)
                        attrs["output.value"] = json.dumps(result, default=str) if not isinstance(result, str) else result
                        return result
                    except Exception as exc:
                        err_msg = str(exc)
                        raise
                    finally:
                        _CURRENT_TRACE.reset(token)
                        self._record_span(
                            trace_id=trace_id,
                            span_id=span_id,
                            parent_span_id=parent_span_id,
                            name=span_name,
                            span_type=span_type,
                            start_ns=start_ns,
                            end_ns=time.time_ns(),
                            attributes=attrs,
                            error_msg=err_msg,
                        )

                return async_wrapper  # type: ignore[return-value]

            @functools.wraps(fn)
            def sync_wrapper(*args: Any, **kwargs: Any) -> Any:
                parent = _CURRENT_TRACE.get()
                trace_id = parent[0] if parent else secrets.token_hex(16)
                parent_span_id = parent[1] if parent else None
                span_id = secrets.token_hex(8)
                token = _CURRENT_TRACE.set((trace_id, span_id))
                start_ns = time.time_ns()
                attrs: Dict[str, Any] = {"input.value": json.dumps({"args": args, "kwargs": kwargs}, default=str)}
                if model:
                    attrs["gen_ai.request.model"] = model
                if session_id:
                    attrs["session.id"] = session_id
                if user_id:
                    attrs["user.id"] = user_id
                err_msg: Optional[str] = None
                try:
                    result = fn(*args, **kwargs)
                    attrs["output.value"] = json.dumps(result, default=str) if not isinstance(result, str) else result
                    return result
                except Exception as exc:
                    err_msg = str(exc)
                    raise
                finally:
                    _CURRENT_TRACE.reset(token)
                    self._record_span(
                        trace_id=trace_id,
                        span_id=span_id,
                        parent_span_id=parent_span_id,
                        name=span_name,
                        span_type=span_type,
                        start_ns=start_ns,
                        end_ns=time.time_ns(),
                        attributes=attrs,
                        error_msg=err_msg,
                    )

            return sync_wrapper  # type: ignore[return-value]

        return decorator

    def _http_json(
        self,
        method: str,
        path: str,
        body: Optional[Dict[str, Any]] = None,
        extra_headers: Optional[Dict[str, str]] = None,
        use_api_base: bool = False,
    ) -> Tuple[int, Dict[str, str], Any]:
        url = f"{self.api_base_url if use_api_base else self.base_url}{path}"
        headers = {"Authorization": self._auth_header}
        if extra_headers:
            headers.update(extra_headers)
        data = None
        if body is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(body).encode("utf-8")

        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                raw = resp.read().decode("utf-8")
                resp_headers = {k.lower(): v for k, v in resp.headers.items()}
                return resp.status, resp_headers, json.loads(raw) if raw else None
        except urllib.error.HTTPError as err:
            if err.code == 304:
                return 304, {k.lower(): v for k, v in err.headers.items()}, None
            raise

    def flush(self) -> int:
        with self._lock:
            if not self._pending_spans:
                return 0
            batch = list(self._pending_spans)
            self._pending_spans.clear()

        payload = {
            "resourceSpans": [
                {
                    "resource": {"attributes": [_to_otlp_attr("service.name", self.service_name)]},
                    "scopeSpans": [
                        {
                            "scope": {"name": "rea-oea-python", "version": "0.1.0"},
                            "spans": batch,
                        }
                    ],
                }
            ]
        }
        try:
            status, _, _ = self._http_json("POST", "/api/public/otel/v1/traces", payload)
        except Exception:
            # Requeue at the front so spans retry on the next flush instead
            # of being silently dropped on transient network failures.
            with self._lock:
                self._pending_spans = batch + self._pending_spans
            raise
        if status >= 400:
            with self._lock:
                self._pending_spans = batch + self._pending_spans
            raise RuntimeError(f"OTLP flush failed with status {status}")
        return len(batch)

    def score(
        self,
        *,
        trace_id: str,
        name: str,
        value: float,
        span_id: Optional[str] = None,
        string_value: Optional[str] = None,
        data_type: str = "NUMERIC",
        comment: Optional[str] = None,
    ) -> Any:
        _, _, payload = self._http_json(
            "POST",
            "/api/public/scores",
            {
                "trace_id": trace_id,
                "span_id": span_id,
                "name": name,
                "value": value,
                "string_value": string_value,
                "dataType": data_type,
                "source": "API",
                "comment": comment,
            },
            use_api_base=True,
        )
        return payload

    def _fetch_prompt_origin(
        self, name: str, label: str, version: Optional[int], cache_key: str, etag: Optional[str]
    ) -> PromptHandle:
        query = f"?version={version}" if version is not None else f"?label={urllib.parse.quote(label)}"
        path = f"/api/public/v2/prompts/{urllib.parse.quote(name)}{query}"
        headers = {"If-None-Match": etag} if etag else None
        status, resp_headers, data = self._http_json(
            "GET", path, extra_headers=headers, use_api_base=True
        )

        with self._lock:
            if status == 304 and cache_key in self._prompt_cache:
                self._prompt_cache[cache_key]["fetched_at"] = time.monotonic()
                return self._prompt_cache[cache_key]["handle"]

        handle = PromptHandle(
            name=data["name"],
            version=int(data["version"]),
            type=data.get("type", "chat"),
            template=data["template"],
            labels=list(data.get("labels", [])),
            config=dict(data.get("config", {})),
        )
        with self._lock:
            self._prompt_cache[cache_key] = {
                "handle": handle,
                "etag": resp_headers.get("etag"),
                "fetched_at": time.monotonic(),
                "revalidating": False,
            }
        return handle

    def get_prompt(
        self,
        name: str,
        *,
        label: str = "production",
        version: Optional[int] = None,
    ) -> PromptHandle:
        cache_key = f"{name}:{version if version is not None else label}"
        now = time.monotonic()
        with self._lock:
            cached = self._prompt_cache.get(cache_key)

        if cached:
            age = now - cached["fetched_at"]
            if age < self.prompt_cache_ttl_sec:
                return cached["handle"]
            if age < self.prompt_cache_stale_sec:
                if not cached.get("revalidating"):
                    cached["revalidating"] = True

                    def _bg() -> None:
                        try:
                            self._fetch_prompt_origin(
                                name, label, version, cache_key, cached.get("etag")
                            )
                        except Exception:
                            pass
                        finally:
                            with self._lock:
                                if cache_key in self._prompt_cache:
                                    self._prompt_cache[cache_key]["revalidating"] = False

                    threading.Thread(target=_bg, daemon=True).start()
                return cached["handle"]

        return self._fetch_prompt_origin(
            name, label, version, cache_key, cached.get("etag") if cached else None
        )

    def run_experiment(
        self,
        *,
        name: str,
        dataset: List[Dict[str, Any]],
        task: Callable[[Any], Any],
        evaluator: Callable[[Any, Any], Tuple[bool, float]],
        repetitions: int = 1,
    ) -> Dict[str, Any]:
        k = max(1, repetitions)
        total_passed = 0
        total_trials = 0
        pass_at_k_sum = 0.0
        pass_power_k_sum = 0.0

        for item in dataset:
            item_passed = 0
            for _ in range(k):
                out = task(item["input"])
                passed, _score = evaluator(out, item.get("expected"))
                total_trials += 1
                if passed:
                    total_passed += 1
                    item_passed += 1
            item_pass_at_k = (
                1.0
                if (k - item_passed) < k
                else 1.0 - (math.comb(k - item_passed, k) / math.comb(k, k))
            )
            pass_at_k_sum += item_pass_at_k
            pass_power_k_sum += (item_passed / k) ** k

        count = max(1, len(dataset))
        return {
            "name": name,
            "item_count": len(dataset),
            "repetitions": k,
            "pass_rate": round(total_passed / max(1, total_trials), 4),
            "pass_at_k": round(pass_at_k_sum / count, 4),
            "pass_power_k": round(pass_power_k_sum / count, 4),
        }


_DEFAULT_CLIENT = ReaOeaClient(
    base_url=os.environ.get("REA_OEA_BASE_URL", "http://localhost:4318"),
    api_base_url=os.environ.get("REA_OEA_API_BASE_URL", "http://localhost:3000"),
    public_key=os.environ.get("REA_OEA_PUBLIC_KEY", ""),
    secret_key=os.environ.get("REA_OEA_SECRET_KEY", ""),
)


def observe(**kwargs: Any) -> Callable[[F], F]:
    return _DEFAULT_CLIENT.observe(**kwargs)
