const STORAGE_PREFIX = 'luxhome-payment-access:';

export const paymentAccessConfig = (token) => token
  ? { headers: { 'X-Payment-Access-Token': token } }
  : {};

export const storePaymentAccessToken = (paymentId, token) => {
  if (paymentId && token) {
    window.sessionStorage.setItem(`${STORAGE_PREFIX}${paymentId}`, token);
  }
};

export const getPaymentAccessToken = (paymentId) => (
  paymentId ? window.sessionStorage.getItem(`${STORAGE_PREFIX}${paymentId}`) : null
);
