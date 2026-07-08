import * as bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";

// --- Password hashing (bcryptjs works great in Workers) ---
export async function hashPassword(password: string): Promise<string> {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(password, salt);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

// --- JWT (HS256, signed with your secret) ---
function getJwtKey(secret: string) {
  if (!secret) {
    throw new Error("Server misconfiguration: JWT_SECRET not set (hardcoded in src/index.ts)");
  }
  return new TextEncoder().encode(secret);
}

export interface JwtUser {
  id: number;
  email: string;
}

export async function signJWT(user: JwtUser, secret: string): Promise<string> {
  const key = getJwtKey(secret);
  return await new SignJWT({
    sub: String(user.id),
    email: user.email,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d") // 7 days
    .sign(key);
}

export async function verifyJWT(token: string, secret: string): Promise<JwtUser | null> {
  try {
    const key = getJwtKey(secret);
    const { payload } = await jwtVerify(token, key);
    if (!payload.sub || !payload.email) return null;
    return {
      id: parseInt(payload.sub as string, 10),
      email: payload.email as string,
    };
  } catch {
    return null;
  }
}

export function extractBearerToken(
  authHeader: string | null | undefined,
): string | null {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1] : null;
}
