import type { Route } from "@/types/komari";

export function parsePath(pathname: string): Route {
  const clean = pathname.replace(/\/+$/, "") || "/";
  const match = clean.match(/^\/instance\/([^/]+)$/);
  if (match) {
    return { name: "instance", uuid: decodeURIComponent(match[1]) };
  }
  return { name: "home" };
}

export function toPath(route: Route): string {
  if (route.name === "instance") {
    return `/instance/${encodeURIComponent(route.uuid)}`;
  }
  return "/";
}

export function pushRoute(route: Route): void {
  if (typeof window === "undefined") return;
  const next = toPath(route);
  if (window.location.pathname !== next) {
    window.history.pushState({ route }, "", next);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }
}
