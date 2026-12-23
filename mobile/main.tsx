import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { NewsApp } from "../src/components/news-app";
import { installLocalApi } from "../src/mobile/local-api";
import "../src/app/globals.css";

installLocalApi();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <NewsApp />
  </StrictMode>,
);
