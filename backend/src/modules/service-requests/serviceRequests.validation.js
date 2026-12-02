'use strict';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VN_PHONE_REGEX = /^(?:\+?84|0)(?:3|5|7|8|9)\d{8}$/;

const parseValidDate = (value) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const normalizeContact = (contact = {}, user = null) => {
  const full_name = String(contact?.full_name ?? user?.full_name ?? '').trim();
  const email = String(contact?.email ?? user?.email ?? '').trim().toLowerCase();
  const phone = String(contact?.phone ?? user?.phone ?? '').replace(/\s+/g, '').trim();
  return { full_name, email, phone };
};

/**
 * Validate payload gửi yêu cầu Tour / Thuê xe.
 * @returns {{ errors: string[], data?: object }}
 */
function validateServiceRequestInput(body = {}, service, user = null, now = new Date()) {
  const errors = [];
  const {
    start_at,
    end_at,
    people_count,
    pickup_location,
    customer_note,
    contact,
  } = body || {};

  const startAtDate = parseValidDate(start_at);
  if (!startAtDate) {
    errors.push('Thời gian bắt đầu (start_at) không hợp lệ');
  } else if (startAtDate.getTime() <= now.getTime()) {
    errors.push('Thời gian bắt đầu phải ở trong tương lai');
  }

  let endAtDate = null;
  if (service.service_type === 'car') {
    endAtDate = parseValidDate(end_at);
    if (!endAtDate) {
      errors.push('Thời điểm trả xe (end_at) là bắt buộc');
    } else if (startAtDate && endAtDate.getTime() <= startAtDate.getTime()) {
      errors.push('Thời điểm trả xe phải sau thời điểm nhận xe');
    }
  } else if (end_at !== undefined && end_at !== null && end_at !== '') {
    endAtDate = parseValidDate(end_at);
    if (!endAtDate) {
      errors.push('Thời gian kết thúc không hợp lệ');
    } else if (startAtDate && endAtDate.getTime() <= startAtDate.getTime()) {
      errors.push('Thời gian kết thúc phải sau thời gian bắt đầu');
    }
  }

  let normalizedPeople = null;
  if (service.service_type === 'tour') {
    const parsedPeople = Number(people_count);
    if (!Number.isInteger(parsedPeople) || parsedPeople < 1 || parsedPeople > 50) {
      errors.push('Số người tham gia tour phải là số nguyên từ 1 đến 50');
    } else {
      normalizedPeople = parsedPeople;
    }
  } else if (people_count !== undefined && people_count !== null && people_count !== '') {
    const parsedPeople = Number(people_count);
    if (!Number.isInteger(parsedPeople) || parsedPeople < 1 || parsedPeople > 50) {
      errors.push('Số người không hợp lệ');
    } else {
      normalizedPeople = parsedPeople;
    }
  }

  const trimmedPickup = pickup_location !== undefined && pickup_location !== null
    ? String(pickup_location).trim()
    : '';

  if (service.service_type === 'car' && trimmedPickup.length < 2) {
    errors.push('Địa điểm nhận xe (pickup_location) là bắt buộc');
  }
  if (trimmedPickup.length > 255) {
    errors.push('Địa điểm đón/nhận tối đa 255 ký tự');
  }

  const trimmedNote = customer_note !== undefined && customer_note !== null
    ? String(customer_note).trim()
    : '';
  if (trimmedNote.length > 1000) {
    errors.push('Ghi chú tối đa 1000 ký tự');
  }

  const normalizedContact = normalizeContact(contact, user);
  if (normalizedContact.full_name.length < 2 || normalizedContact.full_name.length > 100) {
    errors.push('Họ và tên phải có từ 2 đến 100 ký tự');
  }
  if (!EMAIL_REGEX.test(normalizedContact.email) || normalizedContact.email.length > 100) {
    errors.push('Email không đúng định dạng');
  }
  if (!VN_PHONE_REGEX.test(normalizedContact.phone)) {
    errors.push('Số điện thoại phải đúng định dạng Việt Nam (VD: 0901234567)');
  }

  if (errors.length > 0) {
    return { errors };
  }

  return {
    errors: [],
    data: {
      start_at: startAtDate,
      end_at: endAtDate,
      people_count: normalizedPeople,
      pickup_location: trimmedPickup || null,
      customer_note: trimmedNote || null,
      contact: normalizedContact,
    },
  };
}

function validatePartnerInput(body = {}, isUpdate = false) {
  const errors = [];
  const data = {};

  if (!isUpdate || body.name !== undefined) {
    const name = String(body.name || '').trim();
    if (name.length < 2 || name.length > 150) {
      errors.push('Tên đối tác phải từ 2 đến 150 ký tự');
    } else {
      data.name = name;
    }
  }

  if (!isUpdate || body.service_type !== undefined) {
    const st = String(body.service_type || '').trim().toLowerCase();
    if (!['tour', 'car'].includes(st)) {
      errors.push('Loại dịch vụ đối tác phải là tour hoặc car');
    } else {
      data.service_type = st;
    }
  }

  if (body.contact_name !== undefined) {
    data.contact_name = String(body.contact_name || '').trim().slice(0, 100) || null;
  }
  if (body.phone !== undefined) {
    const phone = String(body.phone || '').replace(/\s+/g, '').trim();
    if (phone && !VN_PHONE_REGEX.test(phone)) {
      errors.push('Số điện thoại đối tác không hợp lệ');
    } else {
      data.phone = phone || null;
    }
  }
  if (body.email !== undefined) {
    const email = String(body.email || '').trim().toLowerCase();
    if (email && !EMAIL_REGEX.test(email)) {
      errors.push('Email đối tác không hợp lệ');
    } else {
      data.email = email || null;
    }
  }
  if (body.cancel_policy !== undefined) {
    data.cancel_policy = String(body.cancel_policy || '').trim().slice(0, 2000) || null;
  }
  if (body.is_active !== undefined) {
    data.is_active = Boolean(body.is_active);
  }

  return { errors, data };
}

function validatePartnerServiceInput(body = {}, isUpdate = false) {
  const errors = [];
  const data = {};

  if (!isUpdate || body.partner_id !== undefined) {
    const partnerId = Number(body.partner_id);
    if (!Number.isInteger(partnerId) || partnerId <= 0) {
      errors.push('partner_id không hợp lệ');
    } else {
      data.partner_id = partnerId;
    }
  }

  if (!isUpdate || body.service_type !== undefined) {
    const st = String(body.service_type || '').trim().toLowerCase();
    if (!['tour', 'car'].includes(st)) {
      errors.push('service_type phải là tour hoặc car');
    } else {
      data.service_type = st;
    }
  }

  if (!isUpdate || body.title !== undefined) {
    const title = String(body.title || '').trim();
    if (title.length < 3 || title.length > 200) {
      errors.push('Tên dịch vụ phải từ 3 đến 200 ký tự');
    } else {
      data.title = title;
    }
  }

  if (body.description !== undefined) {
    data.description = String(body.description || '').trim().slice(0, 3000) || null;
  }
  if (body.city_name !== undefined) {
    data.city_name = String(body.city_name || '').trim().slice(0, 100) || null;
  }
  if (!isUpdate || body.price_from !== undefined) {
    const price = Number(body.price_from);
    if (!Number.isFinite(price) || price < 0) {
      errors.push('Giá tham khảo (price_from) phải >= 0');
    } else {
      data.price_from = Math.round(price);
    }
  }
  if (body.price_unit !== undefined) {
    const unit = String(body.price_unit || '').trim();
    if (!['người', 'ngày', 'chuyến'].includes(unit)) {
      errors.push('Đơn vị giá phải là người, ngày hoặc chuyến');
    } else {
      data.price_unit = unit;
    }
  }
  if (body.image_url !== undefined) {
    data.image_url = String(body.image_url || '').trim().slice(0, 300) || null;
  }
  if (body.is_active !== undefined) {
    data.is_active = Boolean(body.is_active);
  }

  return { errors, data };
}

module.exports = {
  EMAIL_REGEX,
  VN_PHONE_REGEX,
  validateServiceRequestInput,
  validatePartnerInput,
  validatePartnerServiceInput,
};
