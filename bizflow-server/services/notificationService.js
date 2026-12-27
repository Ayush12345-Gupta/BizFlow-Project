import Notification from '../models/Notification.js';

export async function createNotification({
  recipient,
  title,
  message,
  type = 'info',
  relatedApplication = null,
  audience = 'User',
}) {
  if (!recipient) return null;
  try {
    return await Notification.create({
      recipient,
      title,
      message,
      type,
      relatedApplication,
      audience,
      isRead: false,
    });
  } catch (error) {
    console.error('Notification error:', error.message);
    return null;
  }
}

export async function notifyRoles(roles, data) {
  const User = (await import('../models/User.js')).default;
  const users = await User.find({ role: { $in: roles }, accountStatus: 'active' }).select('_id');
  await Promise.all(users.map((user) => createNotification({ ...data, recipient: user._id })));
}

export default { createNotification, notifyRoles };
