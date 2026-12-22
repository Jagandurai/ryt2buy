import { v2 as cloudinary } from "cloudinary";
import { env } from "../env";
import { unavailable } from "../http/errors";

export type Stored = { publicId: string; url: string };
export type VideoInfo = Stored & { bytes: number; duration: number; format: string; width: number; height: number; thumbnailUrl: string; ready: boolean };

export interface Storage {
  uploadImage(data: Buffer, name: string): Promise<Stored>;
  uploadVideo(data: Buffer, name: string): Promise<VideoInfo>;
  videoInfo(publicId: string): Promise<VideoInfo>;
  signUpload(): { uploadUrl: string; fields: Record<string, string> };
  remove(publicId: string, kind: "image" | "video"): Promise<void>;
}

// MP4 (H.264 + AAC), downscaled to at most 1280px, aspect ratio preserved.
const VIDEO_TRANSFORM = "c_limit,h_1280,w_1280,q_auto,vc_h264,ac_aac/f_mp4";

function client() {
  const url = env().CLOUDINARY_URL;
  if (!url) throw unavailable("Media storage is not configured. Set CLOUDINARY_URL.");
  const parsed = new URL(url);
  cloudinary.config({ cloud_name: parsed.hostname, api_key: parsed.username, api_secret: parsed.password, secure: true });
  return { cloud: parsed.hostname, key: parsed.username, secret: parsed.password };
}

const upload = (data: Buffer, options: Record<string, unknown>) =>
  new Promise<any>((resolve, reject) => {
    cloudinary.uploader.upload_stream(options, (error, result) => (error ? reject(new Error(error.message)) : resolve(result))).end(data);
  });

function video(r: any): VideoInfo {
  const derived = r.derived?.[0] ?? r.eager?.[0];
  return {
    publicId: r.public_id,
    url: derived?.secure_url ?? r.secure_url,
    bytes: derived?.bytes ?? r.bytes,
    duration: r.duration ?? 0,
    format: r.format,
    width: r.width,
    height: r.height,
    thumbnailUrl: cloudinary.url(r.public_id, { resource_type: "video", format: "jpg", secure: true, width: 600, crop: "limit" }),
    ready: Boolean(derived?.secure_url && derived?.bytes),
  };
}

const cloudinaryStorage: Storage = {
  async uploadImage(data, name) {
    client();
    const r = await upload(data, { folder: env().CLOUDINARY_FOLDER, public_id: name, resource_type: "image" });
    return { publicId: r.public_id, url: r.secure_url };
  },
  async uploadVideo(data, name) {
    client();
    const r = await upload(data, { folder: env().CLOUDINARY_FOLDER, public_id: name, resource_type: "video", eager: VIDEO_TRANSFORM, eager_async: true });
    return video(r);
  },
  async videoInfo(publicId) {
    client();
    return video(await cloudinary.api.resource(publicId, { resource_type: "video", media_metadata: true }));
  },
  signUpload() {
    const { cloud, key, secret } = client();
    const params = {
      folder: env().CLOUDINARY_FOLDER,
      timestamp: String(Math.floor(Date.now() / 1000)),
      eager: VIDEO_TRANSFORM,
      eager_async: "true",
      allowed_formats: "mp4,mov,webm,m4v",
    };
    return {
      uploadUrl: `https://api.cloudinary.com/v1_1/${cloud}/video/upload`,
      fields: { ...params, api_key: key, signature: cloudinary.utils.api_sign_request(params, secret) },
    };
  },
  async remove(publicId, kind) {
    client();
    await cloudinary.uploader.destroy(publicId, { resource_type: kind, invalidate: true });
  },
};

let current: Storage = cloudinaryStorage;
export const storage = () => current;
export const setStorage = (s: Storage) => void (current = s); // used by tests
