import { handleApi } from "@/lib/handlers";

export function installLocalApi() {
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url, window.location.href);
    if (url.pathname.startsWith("/api/")) {
      return handleApi(request);
    }
    return nativeFetch(request);
  };
}
