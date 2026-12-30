import type { Asset, Kind } from "../../types";

export type PlatformRule = {
  textOnly: boolean;
  maxImages: number;
  maxVideos: number;
  maxTotal: number;
  allowMixed: boolean;
  captionLimit: number;
  titleLimit?: number;
};

export const PLATFORM_RULES: Record<string, PlatformRule> = {
  instagram: {
    textOnly: false,
    maxImages: 10,
    maxVideos: 10,
    maxTotal: 10,
    allowMixed: true,
    captionLimit: 2200,
  },
  facebook: {
    textOnly: true,
    maxImages: 10,
    maxVideos: 1,
    maxTotal: 10,
    allowMixed: false,
    captionLimit: 63206,
  },
  linkedin: {
    textOnly: true,
    maxImages: 20,
    maxVideos: 1,
    maxTotal: 20,
    allowMixed: false,
    captionLimit: 3000,
  },
  youtube: {
    textOnly: false,
    maxImages: 0,
    maxVideos: 1,
    maxTotal: 1,
    allowMixed: false,
    captionLimit: 5000,
    titleLimit: 100,
  },
  threads: {
    textOnly: true,
    maxImages: 20,
    maxVideos: 20,
    maxTotal: 20,
    allowMixed: true,
    captionLimit: 500,
  },
  pinterest: {
    textOnly: false,
    maxImages: 5,
    maxVideos: 1,
    maxTotal: 5,
    allowMixed: false,
    captionLimit: 500,
    titleLimit: 100,
  },
};

const DEFAULT_RULE: PlatformRule = {
  textOnly: true,
  maxImages: 10,
  maxVideos: 1,
  maxTotal: 10,
  allowMixed: false,
  captionLimit: 2200,
};

export type ComputedRestrictions = PlatformRule & {
  titleLimit: number;
  summary: string;
};

/**
 * Dynamically compute the strictest common media & caption restrictions
 * across all selected social networks and post kind.
 */
export function computeRestrictions(
  networks: string[],
  kind: Kind,
): ComputedRestrictions {
  const unique = Array.from(new Set(networks));
  const rules = unique.length
    ? unique.map((n) => PLATFORM_RULES[n] || DEFAULT_RULE)
    : [DEFAULT_RULE];

  const textOnly =
    kind === "text" || (kind !== "reel" && kind !== "video" && rules.every((r) => r.textOnly));
  let maxImages = Math.min(...rules.map((r) => r.maxImages));
  let maxVideos = Math.min(...rules.map((r) => r.maxVideos));
  let maxTotal = Math.min(...rules.map((r) => r.maxTotal));
  let allowMixed = rules.every((r) => r.allowMixed);
  const captionLimit = Math.min(...rules.map((r) => r.captionLimit));
  const titleLimit = Math.min(...rules.map((r) => r.titleLimit ?? 100));

  if (kind === "reel" || kind === "story") {
    maxImages = kind === "reel" ? 0 : Math.min(maxImages, 1);
    maxVideos = Math.min(maxVideos, 1);
    maxTotal = 1;
    allowMixed = false;
  } else if (kind === "video") {
    maxImages = 0;
    maxTotal = Math.min(maxTotal, maxVideos);
    allowMixed = false;
  }

  const parts: string[] = [];
  if (maxImages === 0 && maxVideos > 0) {
    parts.push(`Max ${maxVideos} video${maxVideos > 1 ? "s" : ""}`);
  } else if (maxVideos === 0 && maxImages > 0) {
    parts.push(`Max ${maxImages} image${maxImages > 1 ? "s" : ""}`);
  } else if (allowMixed) {
    parts.push(`Max ${maxTotal} images/videos combined`);
  } else {
    parts.push(
      `Max ${maxImages} image${maxImages > 1 ? "s" : ""} or ${maxVideos} video${maxVideos > 1 ? "s" : ""}`,
    );
  }
  parts.push(`${captionLimit.toLocaleString()} char limit`);

  return {
    textOnly,
    maxImages,
    maxVideos,
    maxTotal,
    allowMixed,
    captionLimit,
    titleLimit,
    summary: parts.join(" · "),
  };
}

/**
 * Validate a list of media attachments against computed restrictions.
 * Returns an error message string if invalid, or null if valid.
 */
export function validateAttachments(
  attachments: Asset[],
  restrictions: ComputedRestrictions,
): string | null {
  const images = attachments.filter((a) => !a.video).length;
  const videos = attachments.filter((a) => !!a.video).length;

  if (attachments.length === 0 && !restrictions.textOnly) {
    return "Selected platforms require at least one media attachment.";
  }
  if (!restrictions.allowMixed && images > 0 && videos > 0) {
    return "Selected platforms do not allow mixing images and videos in the same post.";
  }
  if (images > restrictions.maxImages) {
    return `Too many images (${images}). Maximum allowed for selected platforms is ${restrictions.maxImages}.`;
  }
  if (videos > restrictions.maxVideos) {
    return `Too many videos (${videos}). Maximum allowed for selected platforms is ${restrictions.maxVideos}.`;
  }
  if (attachments.length > restrictions.maxTotal) {
    return `Too many attachments (${attachments.length}). Maximum allowed is ${restrictions.maxTotal}.`;
  }
  return null;
}
