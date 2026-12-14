import { NextRequest, NextResponse } from 'next/server';
import { createSession, sessionCookieOptions } from '@/lib/auth';
import crypto from 'crypto';

export async function POST(req: NextRequest) {
  try {
    const { username, password } = await req.json();
    if (!username || !password) {
      return NextResponse.json({ error: 'Username dan password wajib diisi' }, { status: 400 });
    }

    const adminUsername = process.env.ADMIN_USERNAME;
    const adminPassword = process.env.ADMIN_PASSWORD;
    if (!adminUsername || !adminPassword) {
      return NextResponse.json({ error: 'Admin credentials belum dikonfigurasi' }, { status: 500 });
    }

    const inputUser = Buffer.from(username);
    const expectedUser = Buffer.from(adminUsername);
    const inputPass = Buffer.from(password);
    const expectedPass = Buffer.from(adminPassword);

    const userMatch = inputUser.length === expectedUser.length && crypto.timingSafeEqual(inputUser, expectedUser);
    const passMatch = inputPass.length === expectedPass.length && crypto.timingSafeEqual(inputPass, expectedPass);

    if (!userMatch || !passMatch) {
      return NextResponse.json({ error: 'Username atau password salah' }, { status: 401 });
    }

    const token = await createSession(username);
    const res = NextResponse.json({ success: true });
    res.cookies.set(sessionCookieOptions(token));
    return res;
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
