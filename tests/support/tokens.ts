import jwt from 'jsonwebtoken';

/** A valid access token for route tests (uses JWT_SECRET from .env.test). */
export function tokenFor(role: 'student' | 'volunteer' | 'admin', id = '64b000000000000000000001'): string {
  return jwt.sign({ sub: id, role, email: `${role}@test.local`, type: 'access' }, process.env.JWT_SECRET ?? '', {
    expiresIn: '5m',
  });
}

export function bearer(role: 'student' | 'volunteer' | 'admin'): string {
  return `Bearer ${tokenFor(role)}`;
}
