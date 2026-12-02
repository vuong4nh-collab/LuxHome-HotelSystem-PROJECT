'use strict';

const REQUEST_STATUSES = ['requested', 'confirmed', 'rejected', 'cancelled', 'completed'];

const TRANSITIONS = {
  requested: ['confirmed', 'rejected', 'cancelled'],
  confirmed: ['completed', 'cancelled'],
  rejected: [],
  cancelled: [],
  completed: [],
};

const ORDER_STATUS_MAP = {
  requested: 'REQUESTED',
  confirmed: 'CONFIRMED',
  rejected: 'REJECTED',
  cancelled: 'CANCELLED',
  completed: 'COMPLETED',
};

const STATUS_LABELS_VI = {
  requested: 'Chờ đối tác xác nhận',
  confirmed: 'Đã xác nhận',
  rejected: 'Bị từ chối',
  cancelled: 'Đã hủy',
  completed: 'Hoàn tất',
};

function canTransition(from, to) {
  return (TRANSITIONS[from] || []).includes(to);
}

function toOrderStatus(requestStatus) {
  return ORDER_STATUS_MAP[requestStatus] || 'REQUESTED';
}

module.exports = {
  REQUEST_STATUSES,
  TRANSITIONS,
  STATUS_LABELS_VI,
  canTransition,
  toOrderStatus,
};
