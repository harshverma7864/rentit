const crypto = require('crypto');

// ID documents are encrypted (AES-256-GCM) and kept in the database, never on
// the public image host. Set KYC_ENCRYPTION_KEY to use a key that is
// independent of JWT_SECRET. Changing the key makes stored documents unreadable.
const PREFIX = 'enc:v1:';

const key = () => {
  const secret = process.env.KYC_ENCRYPTION_KEY || process.env.JWT_SECRET;
  if (!secret) throw new Error('KYC_ENCRYPTION_KEY or JWT_SECRET must be set');
  return crypto.createHash('sha256').update(`rentpe-kyc:${secret}`).digest();
};

// Detect the type from the file's bytes, not from what the client claims.
const detectImageType = (b) => {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
};

const encryptDocument = (buffer) => {
  const mime = detectImageType(buffer);
  if (!mime) throw new Error('Documents must be JPEG, PNG or WebP images');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(buffer), cipher.final()]);
  return `${PREFIX}${mime}:${Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')}`;
};

const isEncrypted = (value) => typeof value === 'string' && value.startsWith(PREFIX);

const decryptDocument = (value) => {
  const rest = value.slice(PREFIX.length);
  const split = rest.indexOf(':');
  const raw = Buffer.from(rest.slice(split + 1), 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return { mime: rest.slice(0, split), buffer: Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]) };
};

module.exports = { encryptDocument, decryptDocument, isEncrypted };
