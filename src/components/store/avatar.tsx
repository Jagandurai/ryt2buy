"use client";
import { useState } from "react";

/** Profile picture (e.g. from Google) with a letter fallback. */
export function Avatar({ user, className = "", size }: { user: any; className?: string; size?: number }) {
  const [bad, setBad] = useState(false);
  const letter = String(user?.name || user?.email || "?").trim().charAt(0).toUpperCase();
  const style = size ? { width: size, height: size } : undefined;
  if (user?.avatar && !bad) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={user.avatar} alt="" className={`av-img ${className}`} style={style} referrerPolicy="no-referrer" onError={() => setBad(true)} />;
  }
  return <span className={`av ${className}`} style={style}>{letter}</span>;
}
