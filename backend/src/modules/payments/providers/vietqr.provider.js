const getConfig = () => ({
  bankId: (process.env.BANK_ID || '970422').trim(),
  bankAccount: (process.env.BANK_ACCOUNT || '9704229200638433044').trim(),
  bankAccountName: (process.env.BANK_ACCOUNT_NAME || 'NGUYEN MINH VUONG').trim(),
  bankName: (process.env.BANK_NAME || 'MB Bank / Viettel Money').trim(),
});

exports.buildTransferContent = (txnRef) => {
  const normalized = String(txnRef || '').replace(/[^A-Za-z0-9]/g, '');
  return normalized.startsWith('HTL') ? normalized.slice(0, 25) : `HTL${normalized}`.slice(0, 25);
};

exports.create = async ({ txnRef, amount, addInfo }) => {
  const cfg = getConfig();
  const intAmount = Math.round(Number(amount));
  const transferContent = addInfo || exports.buildTransferContent(txnRef);

  const qrImageUrl =
    `https://img.vietqr.io/image/${encodeURIComponent(cfg.bankId)}-${encodeURIComponent(cfg.bankAccount)}-compact2.png` +
    `?amount=${intAmount}` +
    `&addInfo=${encodeURIComponent(transferContent)}` +
    `&accountName=${encodeURIComponent(cfg.bankAccountName)}`;

  return {
    qrImageUrl,
    transferContent,
    bankId: cfg.bankId,
    bankName: cfg.bankName,
    bankAccount: cfg.bankAccount,
    bankAccountName: cfg.bankAccountName,
  };
};
