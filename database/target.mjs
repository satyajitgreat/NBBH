import { readFileSync } from "node:fs";
import { checkShopHosts } from "./shop-hosts.mjs";

export function target(e = process.env, read = readFileSync) {
  const env = e.APP_ENV;
  const database = "nbbh_" + env;
  if (["local", "test", "recovery"].includes(env)) {
    const url = new URL(e.DATABASE_URL);
    if (url.pathname !== "/" + database || url.search || url.hash ||
        !["postgres:", "postgresql:"].includes(url.protocol) ||
        !["127.0.0.1", "postgres"].includes(url.hostname))
      throw Error("Target blocked");
    return { hosted: false, config: { connectionString: url.href } };
  }
  const domain = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;
  if (!["staging", "production"].includes(env) ||
      e.NODE_ENV !== "production" || e.DATABASE_URL || e.COMPOSE_LOCAL ||
      e.NBBH_DRILL || e.NODE_TLS_REJECT_UNAUTHORIZED === "0" ||
      !domain.test(e.GUEST_HOST ?? "") || !domain.test(e.STAFF_HOST ?? "") ||
      e.GUEST_HOST === e.STAFF_HOST ||
      !["app", "report", "migrate"].includes(e.DB_ROLE))
    throw Error("Invalid hosted target");
  if (e.DB_PROVIDER === "gce-socket") {
    if (env !== "production" || e.DB_HOST || e.PGHOST || e.PGOPTIONS ||
        e.CONTAINER !== "yes" || !/^[0-9a-f]{40}$/.test(e.NBBH_RELEASE ?? ""))
      throw Error("Invalid GCE runtime");
    checkShopHosts(env,{staffHost:e.STAFF_HOST,guestHost:e.GUEST_HOST});
    const approved = read("/run/secrets/production_approval", "utf8").trim();
    const password = read("/run/secrets/db_password","utf8").trim();
    if (approved !== "nbbh.shop "+e.NBBH_RELEASE || !/^[0-9a-f]{64}$/.test(password))
      throw Error("Unapproved release or invalid credential");
    return { hosted:true, config:{ host:"/var/run/postgresql", port:5432,
      database, user:database+"_"+e.DB_ROLE, password, ssl:false } };
  }
  const ecs = e.DB_PROVIDER === "ecs";
  if (ecs) {
    const roles = {api:"app", worker:"app", migrate:"migrate", report:"report"};
    if (e.AWS_EXECUTION_ENV !== "AWS_ECS_FARGATE" ||
        roles[e.SERVICE] !== e.DB_ROLE || e.CONTAINER !== "yes" ||
        e.PGHOST || e.PGOPTIONS ||
        !/^[0-9a-f]{40}$/.test(e.NBBH_RELEASE ?? "") ||
        !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,90}$/.test(e.NBBH_RELEASE_ID ?? "") ||
        (e.SERVICE !== "api" && e.NBBH_ECS_MFA_KEY) ||
        (env !== "production" && e.NBBH_ECS_APPROVAL))
      throw Error("Invalid ECS runtime");
    checkShopHosts(env, {staffHost:e.STAFF_HOST,guestHost:e.GUEST_HOST});
    if (env === "production" &&
        e.NBBH_ECS_APPROVAL !== ["ecs",e.GUEST_HOST,e.DB_HOST,e.NBBH_RELEASE_ID,e.NBBH_RELEASE].join(" "))
      throw Error("Unapproved ECS release");
  }
  if ((!ecs && (env === "production" ? e.DB_PROVIDER !== "lightsail" : e.DB_PROVIDER)) || !domain.test(e.DB_HOST ?? "") ||
      !e.DB_HOST.endsWith(".ap-south-1.rds.amazonaws.com"))
    throw Error("Invalid hosted target");
  // The disconnected container fixture has its own reserved test names.
  const fixture = env === "staging" &&
    e.DB_HOST === "fixture.ap-south-1.rds.amazonaws.com" &&
    e.STAFF_HOST === "staff.example.invalid" && e.GUEST_HOST === "guest.example.invalid";
  if (!fixture) checkShopHosts(env, {staffHost:e.STAFF_HOST,guestHost:e.GUEST_HOST});
  if (!ecs && env === "production") {
    if (e.CONTAINER !== "yes" || e.PGHOST || e.PGOPTIONS ||
        !/^[0-9a-f]{40}$/.test(e.NBBH_RELEASE ?? "") ||
        !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,80}$/.test(e.NBBH_RELEASE_ID ?? ""))
      throw Error("Invalid Lightsail runtime");
    const approved = read("/run/secrets/production_approval", "utf8").trim();
    if (approved !== ["lightsail", e.GUEST_HOST, e.DB_HOST, e.NBBH_RELEASE_ID, e.NBBH_RELEASE].join(" "))
      throw Error("Unapproved Lightsail release");
  }
  const password = ecs ? (e.NBBH_ECS_PASSWORD ?? "").trim() : read("/run/secrets/db_password", "utf8").trim();
  const ca = ecs ? (e.NBBH_ECS_CA ?? "").trim() : read("/run/secrets/db_ca", "utf8").trim();
  if (password.length < 20 || !ca.includes("-----BEGIN CERTIFICATE-----"))
    throw Error("Invalid database secrets");
  return { hosted: true, config: {
    host: e.DB_HOST, database, port: 5432, user: database + "_" + e.DB_ROLE,
    password, ssl: { ca, rejectUnauthorized: true },
  }};
}
