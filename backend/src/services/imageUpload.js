const FormDataStream = require('form-data');
const https = require('https');
const http = require('http');
const crypto = require('crypto');

const UPLOAD_URL = process.env.IMAGE_UPLOAD_URL || 'https://rentpe.store/uploads/upload.php';
const UPLOAD_SECRET = process.env.IMAGE_UPLOAD_SECRET || 'CHANGE_THIS_TO_A_STRONG_SECRET';

// CLOUDINARY_URL looks like cloudinary://<api_key>:<api_secret>@<cloud_name>
async function uploadToCloudinary(buffer, filename, mimeType, folder) {
  const { username: apiKey, password, hostname: cloud } = new URL(process.env.CLOUDINARY_URL);
  // Signed parameters. Large photos are shrunk on arrival to save free-plan storage and traffic.
  const params = {
    allowed_formats: 'jpg,jpeg,png,gif,webp',
    folder: `rentpe/${folder}`,
    timestamp: Math.floor(Date.now() / 1000),
    transformation: 'c_limit,h_1600,w_1600/q_auto',
  };
  const toSign = Object.keys(params).sort().map(k => `${k}=${params[k]}`).join('&');
  const form = new globalThis.FormData();
  Object.entries(params).forEach(([k, v]) => form.append(k, String(v)));
  form.append('api_key', apiKey);
  form.append('signature', crypto.createHash('sha1').update(toSign + decodeURIComponent(password)).digest('hex'));
  form.append('file', new globalThis.Blob([buffer], { type: mimeType }), filename);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, {
    method: 'POST', body: form, signal: AbortSignal.timeout(15000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.secure_url) {
    console.error('[ImageUpload] Cloudinary upload failed:', { status: res.status, folder, error: json.error?.message });
    throw new Error(json.error?.message || `Image upload failed (HTTP ${res.status})`);
  }
  return json.secure_url;
}

/**
 * Upload an image: to Cloudinary when CLOUDINARY_URL is set, otherwise to the PHP hosting server.
 * @param {Buffer} buffer - image data
 * @param {string} filename - original filename
 * @param {string} mimeType - e.g. image/jpeg
 * @param {string} folder - subfolder under images/ (e.g. "items/abc123" or "avatars/xyz")
 * @returns {Promise<string>} a full URL (Cloudinary) or a bare file name (PHP server)
 */
function uploadToHosting(buffer, filename, mimeType, folder) {
  if (process.env.CLOUDINARY_URL) return uploadToCloudinary(buffer, filename, mimeType, folder);
  return new Promise((resolve, reject) => {
    const form = new FormDataStream();
    form.append('image', buffer, { filename, contentType: mimeType });
    form.append('folder', folder);

    const parsed = new URL(UPLOAD_URL);
    const transport = parsed.protocol === 'https:' ? https : http;

    const req = transport.request(
      {
        method: 'POST',
        hostname: parsed.hostname,
        port: parsed.port,
        path: parsed.pathname + parsed.search,
        headers: {
          ...form.getHeaders(),
          'X-Upload-Secret': UPLOAD_SECRET,
        },
        timeout: 15000, // 15 seconds
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try {
            const json = JSON.parse(data);
            if (res.statusCode >= 200 && res.statusCode < 300 && json.filename) {
              resolve(json.filename);
            } else {
              console.error('[ImageUpload] Upload failed:', { status: res.statusCode, url: UPLOAD_URL, folder, response: data });
              reject(new Error(json.error || `Image upload failed (HTTP ${res.statusCode})`));
            }
          } catch {
            console.error('[ImageUpload] Invalid response:', { status: res.statusCode, url: UPLOAD_URL, folder, body: data });
            reject(new Error('Invalid response from image server'));
          }
        });
      },
    );

    req.on('timeout', () => {
      req.destroy();
      console.error('[ImageUpload] Request timed out:', { url: UPLOAD_URL, folder });
      reject(new Error('Image upload timed out'));
    });
    req.on('error', (err) => {
      console.error('[ImageUpload] Request error:', { url: UPLOAD_URL, folder, error: err.message });
      reject(err);
    });
    form.pipe(req);
  });
}

module.exports = { uploadToHosting };
