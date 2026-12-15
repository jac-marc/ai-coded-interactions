import { promises as fs } from "node:fs";
import path from "node:path";

export const runtime = "nodejs";

const AUDIO_FILE_PATH = path.join(
  process.cwd(),
  "app",
  "dreamscape",
  "meditativetiger-deep-healing-tibetan-bowl-frequencies-384704.mp3"
);

const BASE_HEADERS = {
  "Content-Type": "audio/mpeg",
  "Accept-Ranges": "bytes",
  "Cache-Control": "public, max-age=31536000, immutable",
};

let cachedBufferPromise = null;

function loadAudioBuffer() {
  if (!cachedBufferPromise) {
    cachedBufferPromise = fs.readFile(AUDIO_FILE_PATH).catch((err) => {
      cachedBufferPromise = null;
      throw err;
    });
  }
  return cachedBufferPromise;
}

export async function HEAD() {
  try {
    const buffer = await loadAudioBuffer();
    return new Response(null, {
      status: 200,
      headers: {
        ...BASE_HEADERS,
        "Content-Length": String(buffer.byteLength),
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}

export async function GET(request) {
  let buffer;
  try {
    buffer = await loadAudioBuffer();
  } catch {
    return new Response("Audio not found", { status: 404 });
  }

  const size = buffer.byteLength;
  const rangeHeader = request.headers.get("range");

  if (rangeHeader) {
    const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
    if (!match) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${size}` },
      });
    }

    const start = match[1]
      ? Number(match[1])
      : Math.max(0, size - Number(match[2] || 0));
    const end =
      match[1] && match[2]
        ? Math.min(size - 1, Number(match[2]))
        : size - 1;

    if (
      Number.isNaN(start) ||
      Number.isNaN(end) ||
      start < 0 ||
      end >= size ||
      start > end
    ) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${size}` },
      });
    }

    const chunk = buffer.subarray(start, end + 1);
    return new Response(chunk, {
      status: 206,
      headers: {
        ...BASE_HEADERS,
        "Content-Range": `bytes ${start}-${end}/${size}`,
        "Content-Length": String(chunk.byteLength),
      },
    });
  }

  return new Response(buffer, {
    status: 200,
    headers: {
      ...BASE_HEADERS,
      "Content-Length": String(size),
    },
  });
}
