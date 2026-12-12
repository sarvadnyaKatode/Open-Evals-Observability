import type {
  OtlpAnyValue,
  OtlpExportTraceRequest,
  OtlpKeyValue,
  OtlpSpan,
  OtlpSpanEvent,
} from "./types.js";

/**
 * Clean-room protobuf wire-format decoder for OpenTelemetry
 * `opentelemetry.proto.collector.trace.v1.ExportTraceServiceRequest`.
 * Supports standard wire types: 0 (varint), 1 (64-bit), 2 (length-delimited), 5 (32-bit).
 */
class ProtoReader {
  private pos = 0;

  constructor(private readonly buf: Uint8Array) {}

  get eof(): boolean {
    return this.pos >= this.buf.length;
  }

  readTag(): { fieldNumber: number; wireType: number } {
    const tag = Number(this.readVarintBigInt());
    return { fieldNumber: tag >>> 3, wireType: tag & 0x07 };
  }

  readVarintBigInt(): bigint {
    let result = 0n;
    let shift = 0n;
    while (this.pos < this.buf.length) {
      const byte = this.buf[this.pos++] ?? 0;
      result |= BigInt(byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) return result;
      shift += 7n;
      if (shift > 70n) throw new Error("Protobuf varint overflow");
    }
    throw new Error("Unexpected EOF while reading protobuf varint");
  }

  readFixed64BigInt(): bigint {
    if (this.pos + 8 > this.buf.length) throw new Error("Unexpected EOF reading fixed64");
    const view = new DataView(this.buf.buffer, this.buf.byteOffset + this.pos, 8);
    this.pos += 8;
    return view.getBigUint64(0, true);
  }

  readDouble(): number {
    if (this.pos + 8 > this.buf.length) throw new Error("Unexpected EOF reading double");
    const view = new DataView(this.buf.buffer, this.buf.byteOffset + this.pos, 8);
    this.pos += 8;
    return view.getFloat64(0, true);
  }

  readBytes(): Uint8Array {
    const len = Number(this.readVarintBigInt());
    if (len < 0 || this.pos + len > this.buf.length) {
      throw new Error("Unexpected EOF reading length-delimited field");
    }
    const slice = this.buf.subarray(this.pos, this.pos + len);
    this.pos += len;
    return slice;
  }

  readString(): string {
    return Buffer.from(this.readBytes()).toString("utf8");
  }

  skip(wireType: number): void {
    if (wireType === 0) {
      this.readVarintBigInt();
    } else if (wireType === 1) {
      this.pos += 8;
    } else if (wireType === 2) {
      this.readBytes();
    } else if (wireType === 5) {
      this.pos += 4;
    } else {
      throw new Error(`Unsupported protobuf wire type: ${wireType}`);
    }
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex").toLowerCase();
}

function decodeAnyValue(buf: Uint8Array): OtlpAnyValue {
  const reader = new ProtoReader(buf);
  const out: OtlpAnyValue = {};
  while (!reader.eof) {
    const { fieldNumber, wireType } = reader.readTag();
    if (fieldNumber === 1 && wireType === 2) {
      out.stringValue = reader.readString();
    } else if (fieldNumber === 2 && wireType === 0) {
      out.boolValue = reader.readVarintBigInt() !== 0n;
    } else if (fieldNumber === 3 && wireType === 0) {
      out.intValue = BigInt.asIntN(64, reader.readVarintBigInt()).toString();
    } else if (fieldNumber === 4 && wireType === 1) {
      out.doubleValue = reader.readDouble();
    } else if (fieldNumber === 5 && wireType === 2) {
      const arrReader = new ProtoReader(reader.readBytes());
      const values: OtlpAnyValue[] = [];
      while (!arrReader.eof) {
        const tag = arrReader.readTag();
        if (tag.fieldNumber === 1 && tag.wireType === 2) {
          values.push(decodeAnyValue(arrReader.readBytes()));
        } else {
          arrReader.skip(tag.wireType);
        }
      }
      out.arrayValue = { values };
    } else if (fieldNumber === 6 && wireType === 2) {
      const kvReader = new ProtoReader(reader.readBytes());
      const values: OtlpKeyValue[] = [];
      while (!kvReader.eof) {
        const tag = kvReader.readTag();
        if (tag.fieldNumber === 1 && tag.wireType === 2) {
          values.push(decodeKeyValue(kvReader.readBytes()));
        } else {
          kvReader.skip(tag.wireType);
        }
      }
      out.kvlistValue = { values };
    } else if (fieldNumber === 7 && wireType === 2) {
      out.bytesValue = Buffer.from(reader.readBytes()).toString("base64");
    } else {
      reader.skip(wireType);
    }
  }
  return out;
}

function decodeKeyValue(buf: Uint8Array): OtlpKeyValue {
  const reader = new ProtoReader(buf);
  let key = "";
  let value: OtlpAnyValue = {};
  while (!reader.eof) {
    const { fieldNumber, wireType } = reader.readTag();
    if (fieldNumber === 1 && wireType === 2) {
      key = reader.readString();
    } else if (fieldNumber === 2 && wireType === 2) {
      value = decodeAnyValue(reader.readBytes());
    } else {
      reader.skip(wireType);
    }
  }
  return { key, value };
}

function decodeEvent(buf: Uint8Array): OtlpSpanEvent {
  const reader = new ProtoReader(buf);
  let timeUnixNano: string | undefined;
  let name = "";
  const attributes: OtlpKeyValue[] = [];
  while (!reader.eof) {
    const { fieldNumber, wireType } = reader.readTag();
    if (fieldNumber === 1 && wireType === 1) {
      timeUnixNano = reader.readFixed64BigInt().toString();
    } else if (fieldNumber === 2 && wireType === 2) {
      name = reader.readString();
    } else if (fieldNumber === 3 && wireType === 2) {
      attributes.push(decodeKeyValue(reader.readBytes()));
    } else {
      reader.skip(wireType);
    }
  }
  return { timeUnixNano, name, attributes };
}

function decodeStatus(buf: Uint8Array): { code?: number; message?: string } {
  const reader = new ProtoReader(buf);
  const status: { code?: number; message?: string } = {};
  while (!reader.eof) {
    const { fieldNumber, wireType } = reader.readTag();
    if (fieldNumber === 2 && wireType === 2) {
      status.message = reader.readString();
    } else if (fieldNumber === 3 && wireType === 0) {
      status.code = Number(reader.readVarintBigInt());
    } else {
      reader.skip(wireType);
    }
  }
  return status;
}

function decodeSpan(buf: Uint8Array): OtlpSpan {
  const reader = new ProtoReader(buf);
  let traceId = "";
  let spanId = "";
  let parentSpanId: string | undefined;
  let name = "";
  let kind: number | undefined;
  let startTimeUnixNano = "0";
  let endTimeUnixNano: string | undefined;
  const attributes: OtlpKeyValue[] = [];
  const events: OtlpSpanEvent[] = [];
  let status: { code?: number; message?: string } | undefined;

  while (!reader.eof) {
    const { fieldNumber, wireType } = reader.readTag();
    if (fieldNumber === 1 && wireType === 2) {
      traceId = bytesToHex(reader.readBytes());
    } else if (fieldNumber === 2 && wireType === 2) {
      spanId = bytesToHex(reader.readBytes());
    } else if (fieldNumber === 4 && wireType === 2) {
      const hex = bytesToHex(reader.readBytes());
      parentSpanId = hex.length > 0 ? hex : undefined;
    } else if (fieldNumber === 5 && wireType === 2) {
      name = reader.readString();
    } else if (fieldNumber === 6 && wireType === 0) {
      kind = Number(reader.readVarintBigInt());
    } else if (fieldNumber === 7 && wireType === 1) {
      startTimeUnixNano = reader.readFixed64BigInt().toString();
    } else if (fieldNumber === 8 && wireType === 1) {
      endTimeUnixNano = reader.readFixed64BigInt().toString();
    } else if (fieldNumber === 9 && wireType === 2) {
      attributes.push(decodeKeyValue(reader.readBytes()));
    } else if (fieldNumber === 11 && wireType === 2) {
      events.push(decodeEvent(reader.readBytes()));
    } else if (fieldNumber === 15 && wireType === 2) {
      status = decodeStatus(reader.readBytes());
    } else {
      reader.skip(wireType);
    }
  }

  return {
    traceId,
    spanId,
    parentSpanId,
    name,
    kind,
    startTimeUnixNano,
    endTimeUnixNano,
    attributes,
    events,
    status,
  };
}

function decodeResource(buf: Uint8Array): { attributes: OtlpKeyValue[] } {
  const reader = new ProtoReader(buf);
  const attributes: OtlpKeyValue[] = [];
  while (!reader.eof) {
    const { fieldNumber, wireType } = reader.readTag();
    if (fieldNumber === 1 && wireType === 2) {
      attributes.push(decodeKeyValue(reader.readBytes()));
    } else {
      reader.skip(wireType);
    }
  }
  return { attributes };
}

function decodeScope(buf: Uint8Array): { name?: string; version?: string } {
  const reader = new ProtoReader(buf);
  const scope: { name?: string; version?: string } = {};
  while (!reader.eof) {
    const { fieldNumber, wireType } = reader.readTag();
    if (fieldNumber === 1 && wireType === 2) {
      scope.name = reader.readString();
    } else if (fieldNumber === 2 && wireType === 2) {
      scope.version = reader.readString();
    } else {
      reader.skip(wireType);
    }
  }
  return scope;
}

function decodeScopeSpans(buf: Uint8Array): {
  scope?: { name?: string; version?: string };
  spans: OtlpSpan[];
} {
  const reader = new ProtoReader(buf);
  let scope: { name?: string; version?: string } | undefined;
  const spans: OtlpSpan[] = [];
  while (!reader.eof) {
    const { fieldNumber, wireType } = reader.readTag();
    if (fieldNumber === 1 && wireType === 2) {
      scope = decodeScope(reader.readBytes());
    } else if (fieldNumber === 2 && wireType === 2) {
      spans.push(decodeSpan(reader.readBytes()));
    } else {
      reader.skip(wireType);
    }
  }
  return { scope, spans };
}

function decodeResourceSpans(buf: Uint8Array): {
  resource?: { attributes: OtlpKeyValue[] };
  scopeSpans: Array<{ scope?: { name?: string; version?: string }; spans: OtlpSpan[] }>;
} {
  const reader = new ProtoReader(buf);
  let resource: { attributes: OtlpKeyValue[] } | undefined;
  const scopeSpans: Array<{ scope?: { name?: string; version?: string }; spans: OtlpSpan[] }> = [];
  while (!reader.eof) {
    const { fieldNumber, wireType } = reader.readTag();
    if (fieldNumber === 1 && wireType === 2) {
      resource = decodeResource(reader.readBytes());
    } else if (fieldNumber === 2 && wireType === 2) {
      scopeSpans.push(decodeScopeSpans(reader.readBytes()));
    } else {
      reader.skip(wireType);
    }
  }
  return { resource, scopeSpans };
}

export function decodeOtlpTraceProtobuf(payload: Uint8Array): OtlpExportTraceRequest {
  const reader = new ProtoReader(payload);
  const resourceSpans: OtlpExportTraceRequest["resourceSpans"] = [];
  while (!reader.eof) {
    const { fieldNumber, wireType } = reader.readTag();
    if (fieldNumber === 1 && wireType === 2) {
      resourceSpans.push(decodeResourceSpans(reader.readBytes()));
    } else {
      reader.skip(wireType);
    }
  }
  return { resourceSpans };
}

// -----------------------------------------------------------------------------
// Minimal Protobuf Encoder (for contract & integration tests)
// -----------------------------------------------------------------------------

function writeVarint(value: bigint): Uint8Array {
  const bytes: number[] = [];
  let v = BigInt.asUintN(64, value);
  while (v >= 0x80n) {
    bytes.push(Number((v & 0x7fn) | 0x80n));
    v >>= 7n;
  }
  bytes.push(Number(v));
  return Uint8Array.from(bytes);
}

function writeFixed64(value: bigint): Uint8Array {
  const buf = new Uint8Array(8);
  new DataView(buf.buffer).setBigUint64(0, value, true);
  return buf;
}

function writeDouble(value: number): Uint8Array {
  const buf = new Uint8Array(8);
  new DataView(buf.buffer).setFloat64(0, value, true);
  return buf;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function encodeFieldBytes(fieldNumber: number, payload: Uint8Array): Uint8Array {
  return concatBytes([
    writeVarint(BigInt((fieldNumber << 3) | 2)),
    writeVarint(BigInt(payload.length)),
    payload,
  ]);
}

function encodeFieldString(fieldNumber: number, value: string): Uint8Array {
  return encodeFieldBytes(fieldNumber, Buffer.from(value, "utf8"));
}

function encodeFieldVarint(fieldNumber: number, value: bigint): Uint8Array {
  return concatBytes([writeVarint(BigInt((fieldNumber << 3) | 0)), writeVarint(value)]);
}

function encodeFieldFixed64(fieldNumber: number, value: bigint): Uint8Array {
  return concatBytes([writeVarint(BigInt((fieldNumber << 3) | 1)), writeFixed64(value)]);
}

function encodeAnyValue(v: OtlpAnyValue): Uint8Array {
  const parts: Uint8Array[] = [];
  if (v.stringValue !== undefined) parts.push(encodeFieldString(1, v.stringValue));
  if (v.boolValue !== undefined) parts.push(encodeFieldVarint(2, v.boolValue ? 1n : 0n));
  if (v.intValue !== undefined) parts.push(encodeFieldVarint(3, BigInt(v.intValue)));
  if (v.doubleValue !== undefined) {
    parts.push(concatBytes([writeVarint(BigInt((4 << 3) | 1)), writeDouble(v.doubleValue)]));
  }
  if (v.arrayValue?.values) {
    const inner = concatBytes(v.arrayValue.values.map((item) => encodeFieldBytes(1, encodeAnyValue(item))));
    parts.push(encodeFieldBytes(5, inner));
  }
  return concatBytes(parts);
}

function encodeKeyValue(kv: OtlpKeyValue): Uint8Array {
  return concatBytes([
    encodeFieldString(1, kv.key),
    encodeFieldBytes(2, encodeAnyValue(kv.value)),
  ]);
}

function encodeSpan(span: OtlpSpan): Uint8Array {
  const parts: Uint8Array[] = [
    encodeFieldBytes(1, Buffer.from(span.traceId, "hex")),
    encodeFieldBytes(2, Buffer.from(span.spanId, "hex")),
  ];
  if (span.parentSpanId) {
    parts.push(encodeFieldBytes(4, Buffer.from(span.parentSpanId, "hex")));
  }
  parts.push(encodeFieldString(5, span.name));
  if (span.kind !== undefined) parts.push(encodeFieldVarint(6, BigInt(span.kind)));
  parts.push(encodeFieldFixed64(7, BigInt(span.startTimeUnixNano)));
  if (span.endTimeUnixNano !== undefined) {
    parts.push(encodeFieldFixed64(8, BigInt(span.endTimeUnixNano)));
  }
  for (const attr of span.attributes ?? []) {
    parts.push(encodeFieldBytes(9, encodeKeyValue(attr)));
  }
  if (span.status) {
    const st: Uint8Array[] = [];
    if (span.status.message) st.push(encodeFieldString(2, span.status.message));
    if (span.status.code !== undefined) st.push(encodeFieldVarint(3, BigInt(span.status.code)));
    parts.push(encodeFieldBytes(15, concatBytes(st)));
  }
  return concatBytes(parts);
}

export function encodeOtlpTraceProtobuf(req: OtlpExportTraceRequest): Uint8Array {
  const rsParts: Uint8Array[] = [];
  for (const rs of req.resourceSpans) {
    const parts: Uint8Array[] = [];
    if (rs.resource?.attributes?.length) {
      const resBuf = concatBytes(rs.resource.attributes.map((a) => encodeFieldBytes(1, encodeKeyValue(a))));
      parts.push(encodeFieldBytes(1, resBuf));
    }
    for (const ss of rs.scopeSpans ?? []) {
      const ssParts: Uint8Array[] = [];
      if (ss.scope) {
        const sc: Uint8Array[] = [];
        if (ss.scope.name) sc.push(encodeFieldString(1, ss.scope.name));
        if (ss.scope.version) sc.push(encodeFieldString(2, ss.scope.version));
        ssParts.push(encodeFieldBytes(1, concatBytes(sc)));
      }
      for (const sp of ss.spans ?? []) {
        ssParts.push(encodeFieldBytes(2, encodeSpan(sp)));
      }
      parts.push(encodeFieldBytes(2, concatBytes(ssParts)));
    }
    rsParts.push(encodeFieldBytes(1, concatBytes(parts)));
  }
  return concatBytes(rsParts);
}
