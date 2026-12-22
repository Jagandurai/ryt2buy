import { z } from "zod";
import { Admin, Role, syncModels } from "../models";
import { hashPassword } from "../auth/crypto";
import { MODULES } from "@/shared/constants";
import { email, password, required } from "../routes/shared";

const grant = (actions: string[], modules: readonly string[]) => modules.flatMap((m) => actions.map((a) => `${m}:${a}`));
const DAILY = MODULES.filter((m) => !["admins", "settings", "audit"].includes(m));

const ROLES = [
  { name: "Owner", permissions: ["*"] },
  { name: "Manager", permissions: [...grant(["view", "create", "update", "delete", "export", "approve"], DAILY), "settings:view", "audit:view"] },
  { name: "Staff", permissions: grant(["view", "update"], ["orders", "returns", "products", "reviews", "support"]).concat("dashboard:view", "categories:view", "customers:view") },
];

export async function bootstrapOwner(input: { name: string; email: string; password: string }) {
  const data = z.object({ name: required(100), email, password }).parse(input);
  await syncModels();
  for (const role of ROLES) {
    await Role.updateOne({ name: role.name }, { $setOnInsert: { ...role, system: true } }, { upsert: true });
  }
  const owner = await Role.findOne({ name: "Owner" });
  if (await Admin.exists({ role: owner!._id })) throw new Error("An owner already exists. Create more administrators in the admin portal.");
  return Admin.create({ name: data.name, email: data.email, passwordHash: await hashPassword(data.password), role: owner!._id });
}
