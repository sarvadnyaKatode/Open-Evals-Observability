import { NextResponse } from "next/server";
import { canAssignRole, parseOrgRole } from "@/lib/rbac";
import {
  authorizeRequest,
  inviteMember,
  listMembers,
  removeMember,
  updateMemberRole,
} from "@/lib/rbac-repo";

export async function GET(request: Request) {
  const auth = await authorizeRequest(request, { permission: "members:read" });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  return NextResponse.json({ members: listMembers() });
}

export async function POST(request: Request) {
  const auth = await authorizeRequest(request, { permission: "members:manage" });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const body = (await request.json()) as {
    email?: string;
    name?: string;
    role?: string;
    password?: string;
  };
  const role = parseOrgRole(body.role);
  if (!body.email || !role) {
    return NextResponse.json(
      { error: "email and valid role (OWNER | ADMIN | MEMBER | VIEWER) are required" },
      { status: 400 },
    );
  }

  const actorRole = auth.role ?? "ADMIN";
  if (!canAssignRole(actorRole, role)) {
    return NextResponse.json(
      { error: `Role ${actorRole} cannot invite a member with role ${role}` },
      { status: 403 },
    );
  }

  const res = inviteMember({
    email: body.email,
    name: body.name ?? "",
    role,
    password: body.password,
  });
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: 400 });
  }
  return NextResponse.json({ member: res.member }, { status: 201 });
}

export async function PATCH(request: Request) {
  const auth = await authorizeRequest(request, { permission: "members:manage" });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const body = (await request.json()) as { userId?: string; role?: string };
  const role = parseOrgRole(body.role);
  if (!body.userId || !role) {
    return NextResponse.json(
      { error: "userId and valid role (OWNER | ADMIN | MEMBER | VIEWER) are required" },
      { status: 400 },
    );
  }

  const res = updateMemberRole(auth.role ?? "ADMIN", body.userId, role);
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status });
  }
  return NextResponse.json({ member: res.member });
}

export async function DELETE(request: Request) {
  const auth = await authorizeRequest(request, { permission: "members:manage" });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const userId = searchParams.get("userId");
  if (!userId) {
    return NextResponse.json({ error: "userId query parameter is required" }, { status: 400 });
  }

  const res = removeMember(auth.role ?? "ADMIN", userId);
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status });
  }
  return NextResponse.json({ removed: true, userId });
}
