"use client";
import {apiFetch} from "@/lib/api";
import { useEffect, useState } from "react";
import { seedModels, type Model } from "./catalog";

export function useCatalog() {
  const [models, setModels] = useState<Model[]>(seedModels);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    apiFetch("/api/models")
      .then((res) => (res.ok ? res.json() : { models: [] }))
      .then((data: { models?: Model[] }) => {
        if (!active) return;
        const remote = (data.models ?? []).filter(
          (x) => x?.slug && !seedModels.some((s) => s.slug === x.slug)
        );
        setModels([...remote, ...seedModels]);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return { models, loading };
}
