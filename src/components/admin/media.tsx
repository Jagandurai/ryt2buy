"use client";
import { useEffect, useState } from "react";
import Cropper, { type Area } from "react-easy-crop";
import "react-easy-crop/react-easy-crop.css";
import { LuArrowLeft, LuArrowRight, LuCrop, LuStar, LuTrash2, LuUpload } from "react-icons/lu";
import { MEDIA_PROFILES, type MediaProfile } from "@/shared/constants";
import { api } from "./api";
import { Modal, useUi } from "./ui";

export type Asset = { _id: string; url: string; thumbnailUrl?: string; originalUrl?: string; bytes?: number; originalBytes?: number; status?: string };
const kb = (n?: number) => (n ? `${Math.round(n / 1024)} KB` : "");

/** Crop editor with a preview at the storefront container's ratio. Also handles re-cropping. */
function CropDialog({ src, profile, title, busy, onCancel, onConfirm }: {
  src: string; profile: MediaProfile; title: string; busy: boolean; onCancel: () => void; onConfirm: (crop: Area) => void;
}) {
  const target = MEDIA_PROFILES[profile];
  const [natural, setNatural] = useState(1);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [area, setArea] = useState<Area>({ x: 0, y: 0, width: 100, height: 100 });
  const aspect = target.height ? target.width / target.height : natural;
  const reset = () => (setCrop({ x: 0, y: 0 }), setZoom(1));

  return (
    <Modal wide title={title} onClose={onCancel}>
      <p className="mb-2 text-xs text-slate-500">
        {target.label}: {target.height ? `${target.width} × ${target.height}` : "original proportions"}. Drag to reposition.
      </p>
      {/* Editor on the left, preview and controls beside it, so nothing needs scrolling on wide screens. */}
      <div className="grid gap-4 md:grid-cols-[minmax(0,28rem)_minmax(0,1fr)]">
        <div className="relative h-72 overflow-hidden rounded-xl bg-slate-900 sm:h-96 md:h-[min(28rem,65vh)]">
          <Cropper image={src} crop={crop} zoom={zoom} aspect={aspect} onCropChange={setCrop} onZoomChange={setZoom}
            onCropComplete={(percent) => setArea(percent)} onMediaLoaded={(m) => setNatural(m.naturalWidth / m.naturalHeight)} />
        </div>
        <div className="flex flex-col gap-4">
          <div>
            <p className="mb-1 text-sm font-medium">Preview</p>
            <div className="relative w-full overflow-hidden rounded-xl border border-slate-200" style={{ aspectRatio: aspect }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img alt="Crop preview" src={src} className="absolute max-w-none"
                style={{ width: `${10000 / area.width}%`, height: `${10000 / area.height}%`, left: `${(-area.x * 100) / area.width}%`, top: `${(-area.y * 100) / area.height}%` }} />
            </div>
          </div>
          <label className="flex items-center gap-3 text-sm">
            Zoom
            <input type="range" className="min-w-0 flex-1 accent-[var(--color-accent)]" min={1} max={4} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
            <button type="button" className="btn" onClick={reset}>Reset</button>
          </label>
          <div className="mt-auto grid grid-cols-2 gap-2">
            <button type="button" className="btn" onClick={onCancel} disabled={busy}>Skip</button>
            <button type="button" className="btn btn-primary" onClick={() => onConfirm(area)} disabled={busy}>{busy ? "Uploading…" : "Confirm crop"}</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function sendWithProgress(url: string, form: FormData, onProgress: (p: number) => void) {
  return new Promise<any>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      let json: any = null;
      try {
        json = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status < 300 && json) resolve(json);
      else reject(new Error(json?.error?.message ?? `Upload failed (${xhr.status}).`));
    };
    xhr.onerror = () => reject(new Error("Network error during upload."));
    xhr.send(form);
  });
}

type Pending = { file: File; url: string };

/** Single or multiple image upload: every file is cropped before it is sent. */
export function ImageField({ profile, value, onChange, multiple, primary, onPrimary }: {
  profile: MediaProfile; value: Asset[]; onChange: (assets: Asset[]) => void; multiple?: boolean;
  primary?: string | null; onPrimary?: (id: string) => void;
}) {
  const { toast, run } = useUi();
  const [queue, setQueue] = useState<Pending[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [failed, setFailed] = useState<{ item: Pending; crop: Area; message: string }[]>([]);
  const [recrop, setRecrop] = useState<Asset | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const current = queue[0];

  const add = (files: FileList | null) => {
    const images = [...(files ?? [])].filter((f) => f.type.startsWith("image/"));
    const chosen = multiple ? images : images.slice(0, 1);
    const pending = chosen.map((file) => ({ file, url: URL.createObjectURL(file) }));
    setQueue((q) => [...q, ...pending]);
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= value.length || from === to) return;
    const next = [...value];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(next);
  };

  async function upload(item: Pending, crop: Area) {
    const form = new FormData();
    form.set("file", item.file);
    form.set("profile", profile);
    form.set("crop", JSON.stringify({ x: crop.x, y: crop.y, width: crop.width, height: crop.height }));
    setProgress(0);
    try {
      const { data } = await sendWithProgress("/api/v1/admin/media/upload", form, setProgress);
      onChange(multiple ? [...value, data] : [data]);
      setFailed((f) => f.filter((x) => x.item !== item));
      URL.revokeObjectURL(item.url);
    } catch (error: any) {
      toast(error.message, true);
      setFailed((f) => [...f.filter((x) => x.item !== item), { item, crop, message: error.message }]);
    }
    setProgress(null);
    setQueue((q) => q.filter((x) => x !== item));
  }

  return (
    <div>
      {value.length > 0 && (
        <ul className="mb-3 flex flex-wrap gap-3">
          {value.map((asset, i) => (
            <li key={asset._id} draggable={multiple} onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => (e.preventDefault(), drag !== null && move(drag, i), setDrag(null))}
              className={`w-36 rounded-lg border p-1 ${primary === asset._id ? "border-accent ring-2 ring-accent/30" : "border-slate-200"}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={asset.thumbnailUrl || asset.url} alt="" className="h-28 w-full rounded bg-slate-100 object-contain" />
              <p className="mt-1 truncate text-center text-[10px] text-slate-500">{asset.originalBytes ? `${kb(asset.originalBytes)} → ${kb(asset.bytes)}` : ""}</p>
              <div className="flex justify-center gap-1 text-slate-600">
                {multiple && <button type="button" title="Move left" className="cursor-pointer p-1" onClick={() => move(i, i - 1)}><LuArrowLeft /></button>}
                {onPrimary && <button type="button" title="Make primary" className="cursor-pointer p-1" onClick={() => onPrimary(asset._id)}><LuStar className={primary === asset._id ? "fill-amber-400 text-amber-500" : ""} /></button>}
                {asset.originalUrl && <button type="button" title="Adjust crop" className="cursor-pointer p-1" onClick={() => setRecrop(asset)}><LuCrop /></button>}
                <button type="button" title="Remove" className="cursor-pointer p-1 text-red-600" onClick={() => onChange(value.filter((a) => a._id !== asset._id))}><LuTrash2 /></button>
                {multiple && <button type="button" title="Move right" className="cursor-pointer p-1" onClick={() => move(i, i + 1)}><LuArrowRight /></button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <label onDragOver={(e) => e.preventDefault()} onDrop={(e) => (e.preventDefault(), add(e.dataTransfer.files))}
        className="flex cursor-pointer flex-col items-center gap-1 rounded-lg border-2 border-dashed border-slate-300 p-4 text-sm text-slate-500 hover:border-accent">
        <LuUpload />
        {multiple ? "Drop images here or click to choose" : value.length ? "Replace image" : "Drop an image here or click to choose"}
        <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp,image/avif" multiple={multiple}
          onChange={(e) => (add(e.target.files), (e.target.value = ""))} />
      </label>
      {progress !== null && <progress className="mt-2 w-full" value={progress} max={100} />}
      {failed.map((f) => (
        <p key={f.item.url} className="mt-2 flex flex-wrap items-center gap-2 text-sm text-red-700">
          {f.item.file.name}: {f.message}
          <button type="button" className="btn" onClick={() => upload(f.item, f.crop)}>Retry</button>
          <button type="button" className="btn" onClick={() => setFailed((x) => x.filter((y) => y !== f))}>Dismiss</button>
        </p>
      ))}
      {current && (
        <CropDialog key={current.url} src={current.url} profile={profile} busy={progress !== null}
          title={queue.length > 1 ? `Crop image (${queue.length} remaining)` : "Crop image"}
          onCancel={() => setQueue((q) => q.slice(1))} onConfirm={(crop) => upload(current, crop)} />
      )}
      {recrop && (
        <CropDialog src={recrop.originalUrl!} profile={profile} title="Adjust crop" busy={false} onCancel={() => setRecrop(null)}
          onConfirm={async (a) => {
            const ok = await run(async () => {
              const next = await api(`/admin/media/${recrop._id}/crop`, { method: "POST", body: { crop: { x: a.x, y: a.y, width: a.width, height: a.height }, profile } });
              onChange(value.map((v) => (v._id === next._id ? next : v)));
            }, "Crop updated");
            if (ok) setRecrop(null);
          }} />
      )}
    </div>
  );
}

/** One optional video, uploaded straight to media storage and transcoded there. */
export function VideoField({ value, onChange }: { value: Asset | null; onChange: (asset: Asset | null) => void }) {
  const { run } = useUi();
  const [progress, setProgress] = useState<number | null>(null);
  const processing = value?.status === "processing";

  useEffect(() => {
    if (!processing || !value) return;
    const timer = setInterval(async () => {
      const next = await api(`/admin/media/${value._id}/status`).catch(() => null);
      if (next?.status === "ready") onChange(next);
    }, 5000);
    return () => clearInterval(timer);
  }, [processing, value, onChange]);

  const upload = (file: File) =>
    run(async () => {
      setProgress(0);
      try {
        const config = await api("/admin/media/config");
        if (file.size > config.maxVideoMb * 1024 * 1024) throw new Error(`Videos must be ${config.maxVideoMb} MB or smaller.`);
        const signed = await api("/admin/media/upload/sign", { method: "POST" });
        const form = new FormData();
        Object.entries(signed.fields).forEach(([k, v]) => form.set(k, v as string));
        form.set("file", file);
        const result = await sendWithProgress(signed.uploadUrl, form, setProgress);
        onChange(await api("/admin/media/upload/video", { method: "POST", body: { publicId: result.public_id } }));
      } finally {
        setProgress(null);
      }
    }, "Video uploaded");

  return (
    <div>
      {value && (
        <div className="mb-2 max-w-sm">
          <video src={value.url} poster={value.thumbnailUrl} controls className="w-full rounded-lg bg-black" />
          {processing && <p className="text-sm text-amber-700">Optimising video…</p>}
          <button type="button" className="btn btn-danger mt-2" onClick={() => onChange(null)}><LuTrash2 /> Remove video</button>
        </div>
      )}
      <label className="btn">
        <LuUpload /> {value ? "Replace video" : "Upload video"}
        <input type="file" className="sr-only" accept="video/mp4,video/quicktime,video/webm"
          onChange={(e) => (e.target.files?.[0] && upload(e.target.files[0]), (e.target.value = ""))} />
      </label>
      {progress !== null && <progress className="mt-2 block w-full max-w-sm" value={progress} max={100} />}
    </div>
  );
}
