declare global { interface Window { Razorpay?: any } }

/** Loads Razorpay's checkout window once. Resolves false if it cannot be loaded. */
export const loadRazorpay = () => new Promise<boolean>((resolve) => {
  if (typeof window === "undefined") return resolve(false);
  if (window.Razorpay) return resolve(true);
  const s = document.createElement("script");
  s.src = "https://checkout.razorpay.com/v1/checkout.js";
  s.onload = () => resolve(true);
  s.onerror = () => resolve(false);
  document.body.append(s);
});
