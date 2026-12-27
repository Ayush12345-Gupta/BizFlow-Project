import api from './api.js';

export async function listNotifications() {
  const { data } = await api.get('/notifications');
  return {
    notifications: data.notifications || [],
    unreadCount: data.unreadCount || 0,
  };
}

export async function markNotificationRead(id, read = true) {
  const { data } = await api.patch(`/notifications/${id}/${read ? 'read' : 'unread'}`);
  return data.notification;
}

export async function markAllNotificationsRead() {
  const { data } = await api.patch('/notifications/read-all');
  return data;
}

const notificationService = {
  listNotifications,
  markNotificationRead,
  markAllNotificationsRead,
};

export default notificationService;
