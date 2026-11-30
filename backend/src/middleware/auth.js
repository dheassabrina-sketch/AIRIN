import jwt from 'jsonwebtoken';

const jwtSecret = () =>
  process.env.JWT_SECRET || 'airin-demo-only-change-before-deployment';

export function createToken(user) {
  return jwt.sign(
    { sub: user.id, role: user.role, supplierId: user.supplierId || null },
    jwtSecret(),
    { expiresIn: '12h' },
  );
}

export function requireAuth(request, response, next) {
  const [scheme, token] = (request.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    return response.status(401).json({ message: 'Silakan masuk terlebih dahulu.' });
  }

  try {
    request.auth = jwt.verify(token, jwtSecret());
    return next();
  } catch {
    return response.status(401).json({ message: 'Sesi tidak valid atau kedaluwarsa.' });
  }
}

export function requireRole(...roles) {
  return (request, response, next) => {
    if (!request.auth || !roles.includes(request.auth.role)) {
      return response.status(403).json({ message: 'Anda tidak memiliki akses.' });
    }
    return next();
  };
}
