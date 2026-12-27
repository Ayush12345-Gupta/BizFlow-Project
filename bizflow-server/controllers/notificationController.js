import mongoose from 'mongoose';
import Notification from '../models/Notification.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { serializeNotification } from '../utils/serialize.js';

const AUDIENCE_BY_ROLE = {
  business: ['Everyone', 'Business Owners'],
  officer: ['Everyone', 'Officers'],
  admin: ['Everyone', 'Administrators'],
};

function audiencesFor(role) {
  return AUDIENCE_BY_ROLE[role] || ['Everyone'];
}

const getNotifications = asyncHandler(async (req, res) => {
  const audiences = audiencesFor(req.user.role);
  const [personal, broadcasts, personalUnread, broadcastUnread] = await Promise.all([
    Notification.find({ recipient: req.user._id }).populate('relatedApplication', 'applicationNumber'),
    Notification.find({
      recipient: null,
      active: true,
      audience: { $in: audiences },
    }).populate('relatedApplication', 'applicationNumber'),
    Notification.countDocuments({ recipient: req.user._id, isRead: false }),
    Notification.countDocuments({
      recipient: null,
      active: true,
      audience: { $in: audiences },
      readBy: { $ne: req.user._id },
    }),
  ]);

  const combined = [...personal, ...broadcasts]
    .sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt))
    .slice(0, 200)
    .map((notification) => serializeNotification(notification, req.user._id));

  const unreadCount = personalUnread + broadcastUnread;
  res.json({ notifications: combined, unreadCount });
});

async function updateReadState(req, res, read) {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400);
    throw new Error('Invalid notification id.');
  }
  const notification = await Notification.findById(req.params.id)
    .populate('relatedApplication', 'applicationNumber');
  if (!notification) {
    res.status(404);
    throw new Error('Notification not found.');
  }

  if (notification.recipient) {
    if (notification.recipient.toString() !== req.user._id.toString()) {
      res.status(403);
      throw new Error('You do not have access to this notification.');
    }
    notification.isRead = read;
    await notification.save();
  } else {
    const visible = notification.active !== false
      && audiencesFor(req.user.role).includes(notification.audience || 'Everyone');
    if (!visible) {
      res.status(404);
      throw new Error('Notification not found.');
    }
    if (read) {
      await Notification.findByIdAndUpdate(notification._id, { $addToSet: { readBy: req.user._id } });
    } else {
      await Notification.findByIdAndUpdate(notification._id, { $pull: { readBy: req.user._id } });
    }
  }

  const fresh = await Notification.findById(notification._id)
    .populate('relatedApplication', 'applicationNumber');
  res.json({
    message: read ? 'Notification marked as read.' : 'Notification marked as unread.',
    notification: serializeNotification(fresh, req.user._id),
  });
}

const markNotificationRead = asyncHandler(async (req, res) => updateReadState(req, res, true));
const markNotificationUnread = asyncHandler(async (req, res) => updateReadState(req, res, false));

const markAllNotificationsRead = asyncHandler(async (req, res) => {
  await Promise.all([
    Notification.updateMany({ recipient: req.user._id, isRead: false }, { $set: { isRead: true } }),
    Notification.updateMany(
      {
        recipient: null,
        active: true,
        audience: { $in: audiencesFor(req.user.role) },
        readBy: { $ne: req.user._id },
      },
      { $addToSet: { readBy: req.user._id } },
    ),
  ]);
  res.json({ message: 'All notifications marked as read.' });
});

export { getNotifications, markNotificationRead, markNotificationUnread, markAllNotificationsRead };
export default { getNotifications, markNotificationRead, markNotificationUnread, markAllNotificationsRead };
