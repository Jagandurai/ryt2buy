import { z } from "zod";
import { route, type Ctx } from "../http/router";
import { MediaAsset } from "../models";
import { bad, forbidden } from "../http/errors";
import { can } from "../auth/session";
import { env } from "../env";
import { storage } from "../providers/storage";
import { createImage, deleteMedia, mediaStatus, recrop, registerVideo, uploadVideoFile, type Crop } from "../services/media";
import { MEDIA_PROFILES, type MediaProfile } from "@/shared/constants";
import { found, text } from "./shared";

const profile = z.enum(Object.keys(MEDIA_PROFILES) as [MediaProfile, ...MediaProfile[]]);
const percent = z.number().min(0).max(100.01);
const crop = z.object({ x: percent, y: percent, width: percent.positive(), height: percent.positive() });

/** Media is shared by several modules, so editing rights in any of them allow uploads. */
function mayEdit(ctx: Ctx) {
  const modules = ["products", "categories", "blog", "banners", "settings"];
  if (!modules.some((m) => can(ctx.user, `${m}:create`) || can(ctx.user, `${m}:update`))) throw forbidden();
}

const parseCrop = (value: unknown): Crop | undefined => {
  if (!value) return undefined;
  try {
    return crop.parse(JSON.parse(String(value)));
  } catch {
    throw bad("Invalid crop data.");
  }
};
const files = (form: FormData, key: string) => form.getAll(key).filter((f): f is File => f instanceof File && f.size > 0);

route({
  method: "GET", path: "/admin/media/config", auth: "admin",
  handler: () => ({ profiles: MEDIA_PROFILES, maxImageMb: env().MAX_IMAGE_MB, maxVideoMb: env().MAX_VIDEO_MB, maxVideoSeconds: env().MAX_VIDEO_SECONDS }),
});
route({
  method: "POST", path: "/admin/media/upload", auth: "admin", multipart: true, status: 201, limit: [120, 60],
  handler: (ctx) => {
    mayEdit(ctx);
    const [file] = files(ctx.body, "file");
    if (!file) throw bad("Choose an image to upload.");
    return createImage(file, profile.parse(ctx.body.get("profile")), parseCrop(ctx.body.get("crop")), {
      uploadedBy: ctx.user.name, alt: text(200).parse(ctx.body.get("alt") ?? ""),
    });
  },
});
route({
  method: "POST", path: "/admin/media/upload/bulk", auth: "admin", multipart: true, status: 201, limit: [20, 60],
  handler: async (ctx) => {
    mayEdit(ctx);
    const list = files(ctx.body, "files");
    if (!list.length || list.length > 20) throw bad("Upload between 1 and 20 images at a time.");
    const use = profile.parse(ctx.body.get("profile"));
    const crops = JSON.parse(String(ctx.body.get("crops") || "[]"));
    const uploaded: unknown[] = [];
    const failed: { name: string; message: string }[] = [];
    for (const [i, file] of list.entries()) {
      try {
        uploaded.push(await createImage(file, use, crops[i] ? crop.parse(crops[i]) : undefined, { uploadedBy: ctx.user.name }));
      } catch (error: any) {
        failed.push({ name: file.name, message: error.message });
      }
    }
    return { uploaded, failed };
  },
});
route({
  method: "POST", path: "/admin/media/upload/sign", auth: "admin",
  handler: (ctx) => {
    mayEdit(ctx);
    return storage().signUpload();
  },
});
route({
  method: "POST", path: "/admin/media/upload/video", auth: "admin", status: 201, limit: [20, 60], raw: true,
  // Accepts JSON {publicId} after a direct signed upload, or a multipart file.
  handler: async (ctx) => {
    mayEdit(ctx);
    if (ctx.req.headers.get("content-type")?.includes("application/json")) {
      const body = z.object({ publicId: z.string().min(1).max(300) }).parse(await ctx.req.json());
      return registerVideo(body.publicId, ctx.user.name);
    }
    const [file] = files(await ctx.req.formData(), "file");
    if (!file) throw bad("Choose a video to upload.");
    return uploadVideoFile(file, ctx.user.name);
  },
});
route({
  method: "POST", path: "/admin/media/:id/crop", auth: "admin", body: z.object({ crop, profile: profile.optional() }),
  handler: (ctx) => {
    mayEdit(ctx);
    return recrop(ctx.params.id, ctx.body.crop, ctx.body.profile);
  },
});
route({ method: "GET", path: "/admin/media/:id", auth: "admin", handler: (ctx) => found(MediaAsset.findById(ctx.params.id), "Media") });
route({ method: "GET", path: "/admin/media/:id/status", auth: "admin", handler: (ctx) => mediaStatus(ctx.params.id) });
route({
  method: "PATCH", path: "/admin/media/:id", auth: "admin", body: z.object({ alt: text(200) }),
  handler: (ctx) => {
    mayEdit(ctx);
    return found(MediaAsset.findByIdAndUpdate(ctx.params.id, { alt: ctx.body.alt }, { returnDocument: "after" }), "Media");
  },
});
route({
  method: "DELETE", path: "/admin/media/:id", auth: "admin",
  handler: async (ctx) => {
    mayEdit(ctx);
    await deleteMedia(ctx.params.id);
    return { deleted: true };
  },
});

// Customer images for reviews, returns and support.
route({
  method: "POST", path: "/account/uploads", auth: "customer", multipart: true, status: 201, limit: [20, 3600],
  handler: async (ctx) => {
    const [file] = files(ctx.body, "file");
    if (!file) throw bad("Choose an image to upload.");
    const asset = await createImage(file, "attachment", undefined, { owner: ctx.user.id });
    return { id: asset.id, url: asset.url, thumbnailUrl: asset.thumbnailUrl };
  },
});
