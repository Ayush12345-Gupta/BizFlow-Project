export const authorize = (...roles) => (req, res, next) => {
  if (!req.user) {
    res.status(401);
    return next(new Error('Not authorized. Please sign in.'));
  }

  if (!roles.includes(req.user.role)) {
    res.status(403);
    return next(new Error('You do not have permission to perform this action.'));
  }

  return next();
};

export default authorize;
