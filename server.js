const express = require('express');
const multer = require('multer');
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;

const UPLOAD_DIR = path.join(__dirname, 'uploads');
const OUTPUT_DIR = path.join(__dirname, 'outputs');

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(OUTPUT_DIR, { recursive: true });

app.use('/files', express.static(OUTPUT_DIR));

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '.mp4';
    cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`);
  }
});

const upload = multer({ storage });

function runCommand(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr || err.message));
      resolve({ stdout, stderr });
    });
  });
}

function getVideoDuration(filePath) {
  return new Promise((resolve, reject) => {
    execFile(
      'ffprobe',
      [
        '-v', 'error',
        '-show_entries', 'format=duration',
        '-of', 'default=noprint_wrappers=1:nokey=1',
        filePath
      ],
      (err, stdout) => {
        if (err) return reject(new Error('Gagal membaca durasi video.'));
        const dur = parseFloat(stdout.trim());
        if (Number.isNaN(dur)) return reject(new Error('Durasi video tidak valid.'));
        resolve(dur);
      }
    );
  });
}

function safeUnlink(filePath) {
  if (filePath && fs.existsSync(filePath)) {
    fs.unlink(filePath, () => {});
  }
}

app.get('/', (req, res) => {
  res.type('html').send(`<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>WA Compress</title>
  <style>
    * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    body { background: #111b21; color: #e9edef; margin: 0; padding: 18px; display: flex; flex-direction: column; align-items: center; min-height: 100vh; justify-content: center; }
    .card { background: #202c33; width: 100%; max-width: 440px; border-radius: 18px; padding: 22px; box-shadow: 0 8px 24px rgba(0,0,0,0.45); }
    h1 { font-size: 1.35rem; margin: 0 0 6px; color: #00a884; text-align: center; }
    p.sub { font-size: 0.84rem; color: #8696a0; text-align: center; margin: 0 0 18px; }
    .upload-box { border: 2px dashed #00a884; border-radius: 14px; padding: 32px 14px; text-align: center; cursor: pointer; background: rgba(0, 168, 132, 0.08); margin-bottom: 14px; display: block; }
    .upload-box input { display: none; }
    .meta { font-size: 0.82rem; color: #d1d7db; background: #111b21; padding: 10px 12px; border-radius: 10px; margin-bottom: 16px; display: none; text-align: center; }
    button { width: 100%; background: #00a884; color: #111b21; border: none; border-radius: 12px; padding: 15px; font-size: 1.05rem; font-weight: 800; cursor: pointer; }
    button:disabled { background: #374852; color: #8696a0; cursor: not-allowed; }
    .status { margin-top: 14px; font-size: 0.85rem; color: #8696a0; text-align: center; min-height: 20px; word-break: break-word; }
    .results { margin-top: 16px; display: none; flex-direction: column; gap: 12px; }
    .item { background: #111b21; padding: 12px; border-radius: 12px; border: 1px solid #374852; }
    .item video { width: 100%; max-height: 260px; border-radius: 8px; background: #000; }
    .dl { display: block; text-decoration: none; background: #00a884; color: #111b21; padding: 11px; border-radius: 10px; font-weight: 700; margin-top: 8px; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <h1>WA Compress</h1>
    <p class="sub">Upload video (maks. 60 detik) • 1 video utuh di server</p>

    <label class="upload-box">
      <span id="labelText">Pilih Video</span>
      <input type="file" id="videoInput" accept="video/*">
    </label>

    <div class="meta" id="metaBox"></div>

    <button id="compressBtn" disabled>Compress</button>
    <div class="status" id="statusText"></div>
    <div class="results" id="results"></div>
  </div>

  <script>
    const input = document.getElementById('videoInput');
    const labelText = document.getElementById('labelText');
    const metaBox = document.getElementById('metaBox');
    const btn = document.getElementById('compressBtn');
    const statusText = document.getElementById('statusText');
    const results = document.getElementById('results');

    let file = null;
    let duration = 0;

    input.addEventListener('change', (e) => {
      const f = e.target.files[0];
      if (!f) return;

      const v = document.createElement('video');
      v.preload = 'metadata';
      v.onloadedmetadata = () => {
        URL.revokeObjectURL(v.src);
        duration = v.duration;
        const sizeMB = (f.size / (1024 * 1024)).toFixed(2);

        if (duration > 61) {
          file = null;
          btn.disabled = true;
          labelText.textContent = 'Pilih Video';
          metaBox.style.display = 'block';
          metaBox.innerHTML = '<span style="color:#ff6b6b;">Maksimal 1 menit (video ini ' + duration.toFixed(1) + ' dtk).</span>';
          return;
        }

        file = f;
        btn.disabled = false;
        labelText.textContent = f.name;
        metaBox.style.display = 'block';
        metaBox.textContent = sizeMB + ' MB • ' + duration.toFixed(1) + ' dtk';
        results.style.display = 'none';
        results.innerHTML = '';
        statusText.textContent = '';
      };
      v.src = URL.createObjectURL(f);
    });

    btn.addEventListener('click', async () => {
      if (!file) return;
      btn.disabled = true;
      results.style.display = 'none';
      results.innerHTML = '';
      statusText.textContent = 'Mengirim ke server...';

      const timer = setTimeout(() => {
        if (btn.disabled) statusText.textContent = 'Sedang memproses di server...';
      }, 2500);

      try {
        const fd = new FormData();
        fd.append('video', file);

        const res = await fetch('/api/optimize', { method: 'POST', body: fd });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || 'Gagal compress');

        statusText.textContent = 'Selesai.';
        results.style.display = 'flex';

        data.results.forEach((item, i) => {
          const el = document.createElement('div');
          el.className = 'item';
          el.innerHTML =
            '<div style="font-size:0.84rem;margin-bottom:6px;"><b>' + item.label + '</b> (' + item.sizeMB + ' MB)</div>' +
            '<video controls src="' + item.url + '"></video>' +
            '<a class="dl" href="' + item.url + '" download="WA_Compress_' + (i + 1) + '.mp4">Download</a>';
          results.appendChild(el);
        });
      } catch (err) {
        statusText.innerHTML = '<span style="color:#ff6b6b;">' + err.message + '</span>';
      } finally {
        clearTimeout(timer);
        btn.disabled = false;
      }
    });
  </script>
</body>
</html>`);
});

app.post('/api/optimize', upload.single('video'), async (req, res) => {
  const inputPath = req.file ? req.file.path : null;
  const createdFiles = [];

  try {
    if (!inputPath) {
      return res.status(400).json({ error: 'File video tidak ditemukan.' });
    }

    const duration = await getVideoDuration(inputPath);
    if (duration > 61) {
      safeUnlink(inputPath);
      return res.status(400).json({ error: 'Maksimal durasi video 60 detik.' });
    }

    const scaleFilter = "scale='if(gt(iw,ih),1080,-2)':'if(gt(iw,ih),-2,1080)'";
    const jobId = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const outFilename = `${jobId}_full.mp4`;
    const outPath = path.join(OUTPUT_DIR, outFilename);

    const args = [
      '-y',
      '-i', inputPath,
      '-vf', scaleFilter,
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-b:v', '3800k',
      '-maxrate', '4200k',
      '-bufsize', '7600k',
      '-r', '30',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-b:a', '128k',
      '-movflags', '+faststart',
      outPath
    ];

    await runCommand('ffmpeg', args);
    createdFiles.push(outPath);

    const stat = fs.statSync(outPath);
    setTimeout(() => safeUnlink(outPath), 15 * 60 * 1000);

    safeUnlink(inputPath);
    return res.json({
      ok: true,
      results: [{
        label: 'Hasil Compress (1 Video Utuh)',
        filename: outFilename,
        url: `/files/${outFilename}`,
        sizeMB: (stat.size / (1024 * 1024)).toFixed(2)
      }]
    });
  } catch (err) {
    safeUnlink(inputPath);
    createdFiles.forEach(safeUnlink);
    return res.status(500).json({ error: err.message || 'Gagal memproses video.' });
  }
});

app.listen(PORT, () => {
  console.log(`Server berjalan di port ${PORT}`);
});
