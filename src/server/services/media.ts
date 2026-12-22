import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { Blog, Category, MediaAsset, Product, ProductVariant, PromotionalBanner, Review, ReturnRequest, StoreSettings, SupportMessage } from "../models";
import { bad, conflict, notFound } from "../http/errors";
import { env } from "../env";
import { storage, type VideoInfo } from "../providers/storage";
import { MEDIA_PROFILES, type MediaProfile } from "@/shared/constants";

export type Crop = { x: number; y: number; width: number; height: number }; // percentages

const FORMATS = ["jpeg", "png", "webp", "heif"]; // heif covers AVIF

export async function readImage(file: File) {
  if (file.size > env().MAX_IMAGE_MB * 1024 * 1024) throw bad(`Images must be ${env().MAX_IMAGE_MB} MB or smaller.`);
  const input = Buffer.from(await file.arrayBuffer());
  // The type is taken from the file contents, not its name or declared MIME type.
  const meta = await sharp(input, { limitInputPixels: 50_000_000 }).metadata().catch(() => null);
  if (!meta || !FORMATS.includes(meta.format!) || (meta.format === "heif" && meta.compression !== "av1")) {
    throw bad("Upload a JPEG, PNG, WebP or AVIF image.");
  }
  // Apply EXIF orientation; sharp drops all other metadata on output.
  const { data, info } = await sharp(input)
    .rotate()
    .resize(4096, 4096, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 92 })
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, inputBytes: input.length };
}

export async function processImage(source: Buffer, profile: MediaProfile, crop?: Crop) {
  const target = MEDIA_PROFILES[profile];
  const { width = 0, height = 0 } = await sharp(source).metadata();
  const ratio = target.height ? target.width / target.height : 0;

  let region = { left: 0, top: 0, width, height };
  if (crop) {
    const left = Math.min(width - 1, Math.max(0, Math.round((crop.x / 100) * width)));
    const top = Math.min(height - 1, Math.max(0, Math.round((crop.y / 100) * height)));
    region = {
      left,
      top,
      width: Math.max(1, Math.min(width - left, Math.round((crop.width / 100) * width))),
      height: Math.max(1, Math.min(height - top, Math.round((crop.height / 100) * height))),
    };
    if (ratio && Math.abs(region.width / region.height / ratio - 1) > 0.03) throw bad("The crop does not match the required aspect ratio.");
  } else if (ratio) {
    const w = Math.min(width, Math.round(height * ratio));
    const h = Math.min(height, Math.round(width / ratio));
    region = { left: Math.floor((width - w) / 2), top: Math.floor((height - h) / 2), width: w, height: h };
  }
  // Never upscale: a small source keeps its own resolution at the same ratio.
  const outWidth = Math.min(target.width, region.width);
  const outHeight = ratio ? Math.round(outWidth / ratio) : undefined;
  const cropped = sharp(source).extract(region).resize(outWidth, outHeight, { fit: "cover" });
  const main = await cropped.clone().webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
  const thumb = await cropped.clone().resize(400, 400, { fit: "inside", withoutEnlargement: true }).webp({ quality: 75 }).toBuffer();
  return { main: main.data, thumb, width: main.info.width, height: main.info.height };
}

export async function createImage(
  file: File,
  profile: MediaProfile,
  crop: Crop | undefined,
  meta: { uploadedBy?: string; owner?: string; alt?: string },
) {
  const image = await readImage(file);
  const output = await processImage(image.data, profile, crop);
  const id = randomUUID();
  const [original, main, thumb] = await Promise.all([
    storage().uploadImage(image.data, `${id}-original`),
    storage().uploadImage(output.main, id),
    storage().uploadImage(output.thumb, `${id}-thumb`),
  ]);
  return MediaAsset.create({
    kind: "image", profile, crop, ...meta,
    publicId: main.publicId, url: main.url, thumbnailUrl: thumb.url,
    originalPublicId: original.publicId, originalUrl: original.url,
    format: "webp", width: output.width, height: output.height,
    bytes: output.main.length, originalBytes: image.inputBytes,
  });
}

export async function recrop(id: string, crop: Crop, profile?: MediaProfile) {
  const asset = await MediaAsset.findOne({ _id: id, kind: "image", owner: null });
  if (!asset) throw notFound("Image");
  const response = await fetch(asset.originalUrl, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw bad("The original image could not be loaded.");
  const use = profile ?? (asset.profile as MediaProfile);
  const output = await processImage(Buffer.from(await response.arrayBuffer()), use, crop);
  // A new name avoids serving a stale cached copy.
  const name = randomUUID();
  const [main, thumb] = await Promise.all([storage().uploadImage(output.main, name), storage().uploadImage(output.thumb, `${name}-thumb`)]);
  const old = asset.publicId;
  asset.set({ publicId: main.publicId, url: main.url, thumbnailUrl: thumb.url, crop, profile: use, width: output.width, height: output.height, bytes: output.main.length });
  await asset.save();
  await Promise.allSettled([storage().remove(old, "image"), storage().remove(`${old}-thumb`, "image")]);
  return asset;
}

function checkVideo(info: VideoInfo) {
  if (!["mp4", "mov", "webm", "m4v"].includes(info.format)) return "Upload an MP4, MOV or WebM video.";
  if (info.duration > env().MAX_VIDEO_SECONDS) return `Videos must be ${env().MAX_VIDEO_SECONDS} seconds or shorter.`;
  return "";
}

async function saveVideo(info: VideoInfo, originalBytes: number, uploadedBy: string) {
  const problem = checkVideo(info);
  if (problem || originalBytes > env().MAX_VIDEO_MB * 1024 * 1024) {
    await storage().remove(info.publicId, "video");
    throw bad(problem || `Videos must be ${env().MAX_VIDEO_MB} MB or smaller.`);
  }
  return MediaAsset.create({
    kind: "video", publicId: info.publicId, url: info.url, thumbnailUrl: info.thumbnailUrl, format: "mp4",
    width: info.width, height: info.height, duration: info.duration, bytes: info.bytes, originalBytes,
    status: info.ready ? "ready" : "processing", uploadedBy,
  });
}

export async function uploadVideoFile(file: File, uploadedBy: string) {
  if (file.size > env().MAX_VIDEO_MB * 1024 * 1024) throw bad(`Videos must be ${env().MAX_VIDEO_MB} MB or smaller.`);
  const data = Buffer.from(await file.arrayBuffer());
  const isIsoMedia = data.subarray(4, 8).toString() === "ftyp";
  const isWebm = data.subarray(0, 4).toString("hex") === "1a45dfa3";
  if (!isIsoMedia && !isWebm) throw bad("Upload an MP4, MOV or WebM video.");
  return saveVideo(await storage().uploadVideo(data, randomUUID()), data.length, uploadedBy);
}

/** Records a video the browser uploaded straight to storage with a signed request. */
export async function registerVideo(publicId: string, uploadedBy: string) {
  if (!publicId.startsWith(`${env().CLOUDINARY_FOLDER}/`)) throw bad("Unknown upload.");
  const existing = await MediaAsset.findOne({ publicId });
  if (existing) return existing;
  const info = await storage().videoInfo(publicId);
  return saveVideo(info, info.bytes, uploadedBy);
}

export async function mediaStatus(id: string) {
  const asset = await MediaAsset.findById(id);
  if (!asset) throw notFound("Media");
  if (asset.status === "processing") {
    const info = await storage().videoInfo(asset.publicId);
    if (info.ready) {
      asset.set({ status: "ready", url: info.url, bytes: info.bytes });
      await asset.save();
    }
  }
  return asset;
}

export async function mediaInUse(id: string) {
  const checks = await Promise.all([
    Product.exists({ $or: [{ images: id }, { thumbnail: id }, { video: id }] }),
    ProductVariant.exists({ images: id }),
    Category.exists({ $or: [{ image: id }, { banner: id }] }),
    PromotionalBanner.exists({ $or: [{ desktopImage: id }, { mobileImage: id }] }),
    Blog.exists({ cover: id }),
    Review.exists({ images: id }),
    ReturnRequest.exists({ images: id }),
    SupportMessage.exists({ attachments: id }),
    StoreSettings.exists({ $or: [{ "general.logo": id }, { "general.favicon": id }, { "seo.ogImage": id }] }),
  ]);
  return checks.some(Boolean);
}

export async function deleteMedia(id: string) {
  const asset = await MediaAsset.findById(id);
  if (!asset) throw notFound("Media");
  if (await mediaInUse(id)) throw conflict("This file is still used. Remove it from the content that uses it first.");
  await asset.deleteOne();
  const ids = [asset.publicId, asset.originalPublicId, asset.kind === "image" ? `${asset.publicId}-thumb` : ""].filter(Boolean);
  await Promise.allSettled(ids.map((p: string) => storage().remove(p, asset.kind)));
}
