"use client";
import { useEffect } from "react";

export type Theme = { businessName?: string; favicon?: string | null; primaryColor?: string; accentColor?: string };

/** Applies the store's colours, tab title from Store Settings. */
export function useTheme(theme?: Theme) {
  const { businessName, primaryColor, accentColor } = theme ?? {};
  useEffect(() => {
    const root = document.documentElement.style;
    const set = (name: string, value?: string) => (value ? root.setProperty(name, value) : root.removeProperty(name));
    set("--color-brand", primaryColor);
    set("--color-brand-dark", primaryColor && `color-mix(in srgb, ${primaryColor} 80%, black)`);
    set("--color-highlight", accentColor);
    // Darkened for links and small text, so light brand colours stay readable on white.
    set("--color-accent", accentColor && `color-mix(in srgb, ${accentColor} 68%, black)`);
    if (businessName) document.title = `${businessName} Admin`;
  }, [businessName, primaryColor, accentColor]);
}
