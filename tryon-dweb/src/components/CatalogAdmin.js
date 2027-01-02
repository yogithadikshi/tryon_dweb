import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  isCategoryAllowedForAudience,
  isExcludedCategoryName,
  normalizeBackendProduct,
} from '../data/jewellery';
import {
  categoriesApi,
  genderCategoriesApi,
  gendersApi,
  metalTypesApi,
  productImagesApi,
  productsApi,
  resolveImageUrl,
  subCategoriesApi,
} from '../services/api';
import JewelleryVisual from './JewelleryVisual';

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);
const ALLOWED_IMAGE_EXT_RE = /\.(jpe?g|png|webp)$/i;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const VIEW_LABELS = ['Front View', 'Side View', 'Back View'];

function validateImageFiles(fileList) {
  const files = Array.from(fileList || []);
  const invalid = [];
  const valid = [];

  files.forEach((file) => {
    const extOk = ALLOWED_IMAGE_EXT_RE.test(file.name || '');
    const typeOk = !file.type || ALLOWED_IMAGE_TYPES.has(file.type.toLowerCase());
    if (!extOk || !typeOk) {
      invalid.push(`${file.name}: only JPG, JPEG, PNG, or WebP files are allowed.`);
      return;
    }
    if (file.size === 0 || file.size > MAX_IMAGE_BYTES) {
      invalid.push(`${file.name}: file size must be between 1 byte and 5 MB.`);
      return;
    }
    valid.push(file);
  });

  return { valid, invalid };
}

function getViewLabel(index, existingCount = 0) {
  return VIEW_LABELS[existingCount + index] || `View ${existingCount + index + 1}`;
}

function normalizePreviewCategory(categoryName) {
  const c = String(categoryName || '').trim().toLowerCase();
  if (!c) return 'none';
  if (c.includes('stud')) return 'gents-stud';
  if (c.includes('earring')) return 'earrings';
  if (c.includes('necklace')) return 'necklace';
  if (c.includes('chain')) return 'chain';
  if (c.includes('ring')) return 'ring';
  if (c.includes('nose')) return 'nose-pin';
  if (c.includes('gents') && c.includes('bracelet')) return 'gents-bracelet';
  if (c.includes('bracelet')) return 'bracelet';
  if (c.includes('tikka')) return 'maang-tikka';
  return 'necklace';
}

function PreviewSlotSvg({ categoryName = '', slotName = 'Front' }) {
  const cat = normalizePreviewCategory(categoryName);

  // Clean neutral dashed silhouette before any category is picked
  if (cat === 'none') {
    return (
      <svg
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        data-preview-category="none"
        data-preview-slot={slotName}
        className="w-full h-full text-[#60A5FA]/75"
      >
        <path
          d="M23 11C23 9.5 24 8 26 8H38C40 8 41 9.5 41 11V17C41 21 44 24 50 26C52 26.7 53 28.5 52.5 31L49 48C48.5 51 46 53 43 53H21C18 53 15.5 51 15 48L11.5 31C11 28.5 12 26.7 14 26C20 24 23 21 23 17V11Z"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeDasharray="3 2.5"
        />
        <path
          d="M21 19C23.5 27.5 40.5 27.5 43 19"
          stroke="#93C5FD"
          strokeWidth="1.35"
          strokeLinecap="round"
        />
        <circle cx="32" cy="28" r="2" stroke="#BFDBFE" strokeWidth="1.1" fill="rgba(147,197,253,0.22)" />
      </svg>
    );
  }

  // Dedicated Gents Chain / Chain Cuban curb link Front / Side / Back silhouettes
  if (cat === 'chain') {
    const frontLinks = [
      [21.5, 20.5, 62], [22.8, 25, 52], [25.2, 29.2, 40], [28.4, 32.4, 24],
      [32, 33.6, 0],
      [35.6, 32.4, -24], [38.8, 29.2, -40], [41.2, 25, -52], [42.5, 20.5, -62],
    ];
    const sideLinks = [
      [23.5, 19.5, 66], [24.2, 24.4, 58], [25.8, 29, 44], [28.6, 32.5, 22],
      [32.4, 33.6, -8], [36, 31.8, -34], [38.8, 28, -50], [40.8, 23.2, -62],
    ];
    const backLinks = [
      [21.5, 20.5, 24], [24.8, 22, 16], [28.4, 23, 8], [32, 23.3, 0],
      [35.6, 23, -8], [39.2, 22, -16], [42.5, 20.5, -24],
    ];

    if (slotName === 'Side') {
      return (
        <svg
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
          data-preview-category="chain"
          data-preview-slot="Side"
          className="w-full h-full"
        >
          <ellipse cx="32" cy="12" rx="7" ry="2.2" stroke="#60A5FA" strokeWidth="1.2" strokeDasharray="3 2.2" />
          <path
            d="M25 12C24.8 17 22 20 17 22.5C14.5 23.8 14 26 15.2 29.5L21 47C22 49.5 24 51 27 51H39C42.5 51 45 49 46 46L50 30C51 26.5 49 24 46 22C41 19 39 16 39 12"
            stroke="#60A5FA"
            strokeWidth="1.2"
            strokeDasharray="3 2.2"
            strokeLinejoin="round"
          />
          {sideLinks.map(([cx, cy, rot], idx) => (
            <ellipse
              key={idx}
              cx={cx}
              cy={cy}
              rx="2.6"
              ry="1.5"
              transform={`rotate(${rot} ${cx} ${cy})`}
              stroke="#93C5FD"
              strokeWidth="1.2"
            />
          ))}
        </svg>
      );
    }

    if (slotName === 'Back') {
      return (
        <svg
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
          data-preview-category="chain"
          data-preview-slot="Back"
          className="w-full h-full"
        >
          <path
            d="M23.5 11.5C28 10.5 36 10.5 40.5 11.5M23.5 11.5C23.5 16.5 20 20 12 24C10 25 9.5 27.5 10.5 30.5L15 47C16 50 18.5 51.5 22 51.5H42C45.5 51.5 48 50 49 47L53.5 30.5C54.5 27.5 54 25 52 24C44 20 40.5 16.5 40.5 11.5"
            stroke="#60A5FA"
            strokeWidth="1.2"
            strokeDasharray="3 2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {backLinks.map(([cx, cy, rot], idx) => (
            <ellipse
              key={idx}
              cx={cx}
              cy={cy}
              rx="2.5"
              ry="1.45"
              transform={`rotate(${rot} ${cx} ${cy})`}
              stroke="#93C5FD"
              strokeWidth="1.2"
            />
          ))}
        </svg>
      );
    }

    // Front View: Broad dashed male bust + Cuban link curb chain
    return (
      <svg
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        data-preview-category="chain"
        data-preview-slot="Front"
        className="w-full h-full"
      >
        <ellipse cx="32" cy="12" rx="7.5" ry="2.2" stroke="#60A5FA" strokeWidth="1.2" strokeDasharray="3 2.2" />
        <path
          d="M24.5 12C24.5 16.5 20.5 20 12.5 24C10 25.2 9.5 27.5 10.5 30.5L15 47C16 50 18.5 51.5 22 51.5H42C45.5 51.5 48 50 49 47L53.5 30.5C54.5 27.5 54 25.2 51.5 24C43.5 20 39.5 16.5 39.5 12"
          stroke="#60A5FA"
          strokeWidth="1.2"
          strokeDasharray="3 2.2"
          strokeLinejoin="round"
        />
        {frontLinks.map(([cx, cy, rot], idx) => (
          <ellipse
            key={idx}
            cx={cx}
            cy={cy}
            rx="2.6"
            ry="1.5"
            transform={`rotate(${rot} ${cx} ${cy})`}
            stroke="#93C5FD"
            strokeWidth="1.2"
          />
        ))}
      </svg>
    );
  }

  // Exact Front / Side / Back Necklace designs matching DIKSHI gold & sapphire-blue reference
  if (cat === 'necklace') {
    const isNecklace = cat === 'necklace';
    const beadFill = isNecklace ? '#3B82F6' : '#E7CA82';
    const frontBeads = [
      [18.5, 19.5], [19.8, 22.8], [21.8, 25.8], [24.4, 28.4], [27.7, 30.2],
      [32, 31],
      [36.3, 30.2], [39.6, 28.4], [42.2, 25.8], [44.2, 22.8], [45.5, 19.5],
    ];
    const sideBeads = [
      [21, 17.5], [20.6, 21], [21.5, 24.4], [23.6, 27.4], [26.8, 29.6],
      [30.8, 30.4], [34.8, 29.8], [38.5, 27.8], [41.5, 24.5], [43.3, 20.5],
    ];
    const backBeads = [
      [17, 25.5], [20.5, 27.4], [24.2, 28.7], [28, 29.4],
      [36, 29.4], [39.8, 28.7], [43.5, 27.4], [47, 25.5],
    ];

    if (slotName === 'Side') {
      return (
        <svg
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
          data-preview-category={cat}
          data-preview-slot="Side"
          className="w-full h-full"
        >
          {/* 3/4 angled jewellery bust & stand */}
          <ellipse cx="32.5" cy="11.5" rx="7.5" ry="3.2" stroke="#60A5FA" strokeWidth="1.25" />
          <path
            d="M25 11.5C24.5 16.5 21 20 15.5 22.5C13 23.8 12.8 27 14 31L18.5 45.5C20 49.5 24 51.5 29.5 51.5C35.5 51.5 40 48.5 42.5 43.5L47 32.5C49 27.5 49.5 22.5 45 19.5C41 17 40.2 14.5 40 11.5"
            stroke="#60A5FA"
            strokeWidth="1.25"
            strokeLinejoin="round"
          />
          <path
            d="M23.5 51.2V54.5C23.5 56.2 35.5 56.2 35.5 54.5V50.5"
            stroke="#60A5FA"
            strokeWidth="1.2"
          />
          <path
            d="M19.5 54.8C22 57.5 36.5 57.5 39.5 54.2"
            stroke="#60A5FA"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
          {/* Draped beaded gold & blue necklace on side bust */}
          <path
            d="M21 17.5C20.5 29 31.5 33.5 43.3 20.5"
            stroke="#E7CA82"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
          {sideBeads.map(([cx, cy], i) => (
            <circle
              key={i}
              cx={cx}
              cy={cy}
              r={i >= 3 && i <= 6 ? 1.85 : 1.5}
              fill={beadFill}
              fillOpacity={isNecklace ? 0.78 : 0.9}
              stroke="#E7CA82"
              strokeWidth="1.05"
            />
          ))}
          {isNecklace && (
            <path
              d="M26.8 32.6C28.4 35.5 29 38.2 27.3 39.8C25.6 41.2 23.3 40 23.5 37.8C23.7 35.7 25.3 33.8 26.8 32.6Z"
              fill="#60A5FA"
              fillOpacity="0.72"
              stroke="#E7CA82"
              strokeWidth="1.25"
              strokeLinejoin="round"
            />
          )}
        </svg>
      );
    }

    if (slotName === 'Back') {
      return (
        <svg
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
          data-preview-category={cat}
          data-preview-slot="Back"
          className="w-full h-full"
        >
          {/* Back-of-neck & shoulder line */}
          <ellipse cx="32" cy="14" rx="11.5" ry="2.6" stroke="#60A5FA" strokeWidth="1.2" />
          <path
            d="M20.5 14C20.5 21 17.5 24 9.5 28.5M43.5 14C43.5 21 46.5 24 54.5 28.5"
            stroke="#60A5FA"
            strokeWidth="1.25"
            strokeLinecap="round"
          />
          <path d="M18.5 24.5C24.5 27.5 39.5 27.5 45.5 24.5" stroke="#60A5FA" strokeWidth="1" strokeOpacity="0.75" />
          {/* Rear chain + oval clasp + adjustable drop tail */}
          <path d="M15.5 24.6C23 29.8 41 29.8 48.5 24.6" stroke="#E7CA82" strokeWidth="1.35" strokeLinecap="round" />
          {backBeads.map(([cx, cy], i) => (
            <circle
              key={i}
              cx={cx}
              cy={cy}
              r="1.55"
              fill={beadFill}
              fillOpacity={isNecklace ? 0.78 : 0.9}
              stroke="#E7CA82"
              strokeWidth="1.05"
            />
          ))}
          <rect
            x="29.3"
            y="27.7"
            width="5.4"
            height="3.6"
            rx="1.8"
            fill="#071833"
            stroke="#E7CA82"
            strokeWidth="1.35"
          />
          <path d="M32 31.3V37.2" stroke="#E7CA82" strokeWidth="1.2" />
          <circle cx="32" cy="34.4" r="1.2" fill="#071833" stroke="#E7CA82" strokeWidth="1" />
          <path
            d="M32 37.3C33.3 39.1 33.7 40.8 32 41.8C30.3 40.8 30.7 39.1 32 37.3Z"
            fill="#60A5FA"
            fillOpacity="0.78"
            stroke="#E7CA82"
            strokeWidth="1.1"
          />
        </svg>
      );
    }

    // Front View: dashed bust silhouette + beaded necklace + center teardrop jewel
    return (
      <svg
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        data-preview-category={cat}
        data-preview-slot="Front"
        className="w-full h-full"
      >
        <ellipse cx="32" cy="11.5" rx="8.5" ry="2.4" stroke="#60A5FA" strokeWidth="1.15" strokeDasharray="3 2.2" />
        <path
          d="M23.5 12C23.5 17 20.5 20.5 14 23C11.5 24 10.5 26.5 11.5 29.5L15 47C15.8 50.5 18.5 52.5 22 52.5H42C45.5 52.5 48.2 50.5 49 47L52.5 29.5C53.5 26.5 52.5 24 50 23C43.5 20.5 40.5 17 40.5 12"
          stroke="#60A5FA"
          strokeWidth="1.2"
          strokeDasharray="3.2 2.4"
        />
        <path
          d="M17.5 20C14 29 19 42 32 46.5C45 42 50 29 46.5 20"
          stroke="#60A5FA"
          strokeOpacity="0.55"
          strokeWidth="1.1"
          strokeDasharray="3 2.5"
        />
        <path
          d="M18.5 19.5C21.5 34.5 42.5 34.5 45.5 19.5"
          stroke="#E7CA82"
          strokeWidth="1.45"
          strokeLinecap="round"
        />
        {frontBeads.map(([cx, cy], i) => (
          <circle
            key={i}
            cx={cx}
            cy={cy}
            r={i === 5 ? 2.1 : 1.7}
            fill={beadFill}
            fillOpacity={isNecklace ? 0.78 : 0.9}
            stroke="#E7CA82"
            strokeWidth="1.1"
          />
        ))}
        {isNecklace && (
          <path
            d="M32 33.4C34.2 37.2 35.1 40.8 32 42.5C28.9 40.8 29.8 37.2 32 33.4Z"
            fill="#60A5FA"
            fillOpacity="0.75"
            stroke="#E7CA82"
            strokeWidth="1.35"
            strokeLinejoin="round"
          />
        )}
      </svg>
    );
  }

  if (cat === 'ring') {
    const frontPave = [
      [14.2, 31], [15.2, 28], [16.8, 25.3], [18.8, 23],
      [45.2, 23], [47.2, 25.3], [48.8, 28], [49.8, 31],
    ];
    const sidePave = [
      [21.6, 36.2], [21.9, 32.8], [22.6, 29.5], [23.8, 26.6], [25.3, 24.2],
      [40.6, 23.6], [42.1, 26], [43.2, 28.8],
    ];
    const backPave = [
      [12.5, 34.8], [15, 32.5], [17.8, 30.6], [20.7, 29],
      [43.3, 29], [46.2, 30.6], [49, 32.5], [51.5, 34.8],
    ];

    if (slotName === 'Side') {
      return (
        <svg
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
          data-preview-category="ring"
          data-preview-slot="Side"
          className="w-full h-full"
        >
          {/* 3/4 angled gold shank with inner wall thickness */}
          <ellipse cx="33.5" cy="36.5" rx="11" ry="17.5" stroke="#E7CA82" strokeWidth="1.4" />
          <ellipse cx="35.2" cy="36.5" rx="8.4" ry="14.6" stroke="#E7CA82" strokeWidth="1.15" />
          <path d="M27.6 21.8C26.2 26.5 26 45 27.6 51.2" stroke="#E7CA82" strokeOpacity="0.65" strokeWidth="0.95" />
          {/* Angled prongs & cathedral basket */}
          <path
            d="M27.4 22.8L31.4 17.5M38.2 22.8L34.5 17.5M30.5 24.5L32.8 18.8L35.4 24.5"
            stroke="#E7CA82"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Faceted blue diamond crown in 3/4 view */}
          <ellipse cx="32.8" cy="14" rx="7.6" ry="3.8" fill="#3B82F6" fillOpacity="0.62" stroke="#93C5FD" strokeWidth="1.25" />
          <path
            d="M25.3 14.5L28.8 21.5L32.8 23.8L37.2 21.4L40.3 14.5"
            fill="#3B82F6"
            fillOpacity="0.45"
            stroke="#7DD3FC"
            strokeWidth="1.1"
            strokeLinejoin="round"
          />
          <path d="M29 14L32.8 23.8L36.5 14M28.2 12L32.8 10.6L37.4 12" stroke="#BFDBFE" strokeWidth="0.9" />
          {/* 4 prong tips */}
          {[[25.4, 13.6], [32.8, 10.2], [40.2, 13.6], [31.5, 17.6]].map(([px, py], i) => (
            <circle key={i} cx={px} cy={py} r="0.95" fill="#F6E5B5" />
          ))}
          {sidePave.map(([cx, cy], i) => (
            <circle key={i} cx={cx} cy={cy} r="1.2" fill="#60A5FA" fillOpacity="0.88" stroke="#93C5FD" strokeWidth="0.7" />
          ))}
        </svg>
      );
    }

    if (slotName === 'Back') {
      return (
        <svg
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
          data-preview-category="ring"
          data-preview-slot="Back"
          className="w-full h-full"
        >
          {/* Tilted elliptical gold band showing inner contour */}
          <ellipse cx="32" cy="40.5" rx="20.5" ry="11.2" stroke="#E7CA82" strokeWidth="1.45" />
          <ellipse cx="32" cy="40.2" rx="16.2" ry="7.8" stroke="#E7CA82" strokeWidth="1.15" />
          <path d="M12.5 39.5C15 47.5 49 47.5 51.5 39.5" stroke="#E7CA82" strokeOpacity="0.55" strokeWidth="0.95" />
          {/* Cathedral gallery bridge & oval under-gallery bezel */}
          <path
            d="M15.5 35.5C20 27.5 26 24 28.5 20.5M48.5 35.5C44 27.5 38 24 35.5 20.5"
            stroke="#E7CA82"
            strokeWidth="1.25"
            strokeLinecap="round"
          />
          <ellipse cx="32" cy="21" rx="8.2" ry="2.8" fill="#3B82F6" fillOpacity="0.45" stroke="#93C5FD" strokeWidth="1.15" />
          <ellipse cx="32" cy="29.8" rx="4.4" ry="6.2" fill="#071833" stroke="#E7CA82" strokeWidth="1.4" />
          <ellipse cx="32" cy="29.8" rx="2.6" ry="4.2" fill="#3B82F6" fillOpacity="0.45" stroke="#93C5FD" strokeOpacity="0.6" strokeWidth="0.8" />
          {/* 4 prong arms framing the oval gallery */}
          <path
            d="M25 20.5C25 25 27.4 27.2 27.6 30M39 20.5C39 25 36.6 27.2 36.4 30"
            stroke="#E7CA82"
            strokeWidth="1.25"
            strokeLinecap="round"
          />
          {backPave.map(([cx, cy], i) => (
            <circle key={i} cx={cx} cy={cy} r="1.05" fill="#60A5FA" fillOpacity="0.88" stroke="#93C5FD" strokeWidth="0.65" />
          ))}
        </svg>
      );
    }

    // Front View: Upright solitaire band + split cathedral shoulders + faceted blue diamond
    return (
      <svg
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        data-preview-category="ring"
        data-preview-slot="Front"
        className="w-full h-full"
      >
        <circle cx="32" cy="39" r="17.5" stroke="#E7CA82" strokeWidth="1.45" />
        <circle cx="32" cy="39" r="14" stroke="#E7CA82" strokeWidth="1.2" />
        <circle cx="32" cy="39" r="15.8" stroke="#E7CA82" strokeOpacity="0.45" strokeWidth="0.85" />
        {/* Cathedral arms & prong basket */}
        <path
          d="M20.5 26.2L26.2 22.8L32 25L37.8 22.8L43.5 26.2"
          stroke="#E7CA82"
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
        <path
          d="M24.2 15.6L27.5 22.6L32 25L36.5 22.6L39.8 15.6"
          stroke="#E7CA82"
          strokeWidth="1.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Faceted sky-blue solitaire diamond */}
        <path
          d="M24.2 15.6L27.4 11.4H36.6L39.8 15.6L32 24.4L24.2 15.6Z"
          fill="#3B82F6"
          fillOpacity="0.62"
          stroke="#93C5FD"
          strokeWidth="1.25"
          strokeLinejoin="round"
        />
        <path d="M24.2 15.6H39.8M27.4 11.4L29.6 15.6L32 24.4L34.4 15.6L36.6 11.4" stroke="#BFDBFE" strokeWidth="0.95" />
        {[[24.2, 15.3], [39.8, 15.3], [27.4, 11.4], [36.6, 11.4]].map(([px, py], i) => (
          <circle key={i} cx={px} cy={py} r="0.95" fill="#F6E5B5" />
        ))}
        {frontPave.map(([cx, cy], i) => (
          <circle key={i} cx={cx} cy={cy} r="1.15" fill="#60A5FA" fillOpacity="0.88" stroke="#93C5FD" strokeWidth="0.65" />
        ))}
      </svg>
    );
  }

  if (cat === 'gents-bracelet') {
    const dashedWrist = (mirrored = false) => (
      <g transform={mirrored ? 'translate(64, 0) scale(-1, 1)' : undefined}>
        <path
          d="M11 23C17 24 22 25 27.5 25M36.5 24.5C41 24 44.5 21 49 21C51.5 21 53.5 22.5 54 24.5M11 41C17 40 22 39 27.5 39M36.5 39.5C41 40.5 44.5 43.5 49 43.5C51.5 43.5 53.5 42 54 40"
          stroke="#60A5FA"
          strokeWidth="1.2"
          strokeDasharray="2.8 2.2"
          strokeLinecap="round"
        />
        <path d="M47 37.5C49 37 51 37.5 52.5 38.5" stroke="#60A5FA" strokeOpacity="0.7" strokeWidth="1" strokeDasharray="2 1.8" strokeLinecap="round" />
      </g>
    );

    if (slotName === 'Side') {
      return (
        <svg
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
          data-preview-category="gents-bracelet"
          data-preview-slot="Side"
          className="w-full h-full"
        >
          {dashedWrist(false)}
          {/* Curved C-side wrap bracelet around horizontal wrist */}
          <path
            d="M34 19.5C38.5 20.5 40.5 25.5 40.5 32C40.5 38.5 38.5 43.5 34 44.5"
            stroke="#93C5FD"
            strokeWidth="1.25"
            strokeLinecap="round"
          />
          <path
            d="M33.5 19.5C28 20.5 26 25.5 26 32C26 38.5 28 43.5 33.5 44.5C35.2 44.5 36.2 43 35.8 40.8C34.2 40 31.8 39 30.8 37.5V26.5C31.8 25 34.2 24 35.8 23.2C36.2 21 35.2 19.5 33.5 19.5Z"
            stroke="#93C5FD"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
        </svg>
      );
    }

    if (slotName === 'Back') {
      return (
        <svg
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
          data-preview-category="gents-bracelet"
          data-preview-slot="Back"
          className="w-full h-full"
        >
          {dashedWrist(true)}
          {/* Rear wrist band + center clasp box */}
          <rect x="29" y="19.5" width="6" height="25" rx="2.8" stroke="#93C5FD" strokeWidth="1.2" />
          <rect x="27.8" y="25.5" width="8.4" height="13" rx="2" fill="#071833" stroke="#93C5FD" strokeWidth="1.2" />
        </svg>
      );
    }

    // Front View: Dashed wrist + front rectangular ID-plate bracelet
    return (
      <svg
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        data-preview-category="gents-bracelet"
        data-preview-slot="Front"
        className="w-full h-full"
      >
        {dashedWrist(false)}
        <rect x="28.8" y="19" width="6.4" height="26" rx="2.8" stroke="#93C5FD" strokeWidth="1.2" />
        <rect x="27.5" y="25" width="9" height="14" rx="2.2" fill="#071833" stroke="#93C5FD" strokeWidth="1.25" />
      </svg>
    );
  }

  if (cat === 'bracelet') {
    // Evenly spaced marquee oval blue gemstones around left and right rim of circular bangle
    const frontStoneAngles = [-68, -42, -16, 16, 42, 68, 112, 138, 164, 196, 222, 248];

    if (slotName === 'Side') {
      return (
        <svg
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
          data-preview-category="bracelet"
          data-preview-slot="Side"
          className="w-full h-full"
        >
          {/* 3/4 angled open hinged bracelet band */}
          <g transform="rotate(24 32 32)">
            <path
              d="M39 50.5A15.5 21.5 0 1 1 46.5 34.5"
              stroke="#E7CA82"
              strokeWidth="1.45"
              strokeLinecap="round"
            />
            <path
              d="M36.8 46.8A11.4 17.6 0 1 1 42.6 34.5"
              stroke="#E7CA82"
              strokeWidth="1.25"
              strokeLinecap="round"
            />
            {/* Inner filigree scroll framing side gemstones */}
            <path
              d="M17.5 18.5C15.5 22 15.5 25.5 18 27.5M18 36.5C15.5 39 15.5 42.5 18.5 45.5"
              stroke="#E7CA82"
              strokeOpacity="0.7"
              strokeWidth="1"
              strokeLinecap="round"
            />
            {/* Upper & lower marquise blue stones */}
            <path
              d="M21.5 16.5C23.5 18.5 23.2 21.8 20.5 23.8C18.5 21.5 18.8 18.5 21.5 16.5Z"
              fill="#3B82F6"
              fillOpacity="0.75"
              stroke="#E7CA82"
              strokeWidth="1.15"
            />
            <path
              d="M20.2 37.8C23 40 23.2 43.2 21.2 45.4C18.5 43.2 18.4 40 20.2 37.8Z"
              fill="#3B82F6"
              fillOpacity="0.75"
              stroke="#E7CA82"
              strokeWidth="1.15"
            />
            {/* Featured cushion-cut blue center gemstone in gold bezel */}
            <rect
              x="14.2"
              y="27"
              width="7.6"
              height="7.6"
              rx="2.2"
              fill="#3B82F6"
              fillOpacity="0.8"
              stroke="#E7CA82"
              strokeWidth="1.4"
            />
            <rect
              x="16.1"
              y="28.9"
              width="3.8"
              height="3.8"
              rx="0.9"
              stroke="#93C5FD"
              strokeWidth="0.9"
            />
            {/* Open box clasp + safety latch at lower right */}
            <path
              d="M42.6 34.5H48.2V37.2H45.2V38.6H42.6"
              stroke="#E7CA82"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
            <path d="M48.5 34.5L51.2 35.5V40" stroke="#E7CA82" strokeWidth="1.15" strokeLinecap="round" />
            <path
              d="M36.8 46.8L39.5 48.2L39.5 50.8L37 50.5"
              stroke="#E7CA82"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
          </g>
        </svg>
      );
    }

    if (slotName === 'Back') {
      return (
        <svg
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
          data-preview-category="bracelet"
          data-preview-slot="Back"
          className="w-full h-full"
        >
          {/* Tilted horizontal bracelet showing rear hinge & open foreground box clasp */}
          <path
            d="M27.5 45.5C15.5 44.5 9.5 39 9.5 31.8C9.5 23.2 19.5 17.5 32 17.5C44.5 17.5 54.5 23.2 54.5 31.8C54.5 39 48.5 44.5 36.5 45.5"
            stroke="#E7CA82"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
          <path
            d="M27.5 39.2C18 38.4 13.5 35 13.5 30.8C13.5 24.8 21.8 20.8 32 20.8C42.2 20.8 50.5 24.8 50.5 30.8C50.5 35 46 38.4 36.5 39.2"
            stroke="#E7CA82"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
          <path
            d="M14.2 31.2C16.5 26.8 23.5 24.2 32 24.2C40.5 24.2 47.5 26.8 49.8 31.2"
            stroke="#E7CA82"
            strokeOpacity="0.5"
            strokeWidth="0.95"
          />
          {/* Rear hinge at 12 o'clock */}
          <rect
            x="29.4"
            y="16.8"
            width="5.2"
            height="6.2"
            rx="1.5"
            fill="#071833"
            stroke="#E7CA82"
            strokeWidth="1.3"
          />
          {/* Side filigree scrolls & blue accent stones */}
          <path
            d="M11.2 33.8C14.5 39 18.5 36.2 22.5 41.2M52.8 33.8C49.5 39 45.5 36.2 41.5 41.2"
            stroke="#E7CA82"
            strokeWidth="1.1"
            strokeLinecap="round"
          />
          <ellipse cx="16.8" cy="39.5" rx="2.4" ry="1.4" transform="rotate(20 16.8 39.5)" fill="#3B82F6" fillOpacity="0.72" stroke="#E7CA82" strokeWidth="1" />
          <ellipse cx="47.2" cy="39.5" rx="2.4" ry="1.4" transform="rotate(-20 47.2 39.5)" fill="#3B82F6" fillOpacity="0.72" stroke="#E7CA82" strokeWidth="1" />
          {/* Open box clasp: left tongue + right receiver */}
          <rect x="24.2" y="38.2" width="3.4" height="8.4" rx="0.8" fill="#071833" stroke="#E7CA82" strokeWidth="1.25" />
          <path d="M27.6 40.6H31.8V44.2H27.6" stroke="#E7CA82" strokeWidth="1.25" strokeLinejoin="round" />
          <rect x="36.2" y="38.2" width="3.6" height="8.4" rx="0.8" fill="#071833" stroke="#E7CA82" strokeWidth="1.25" />
        </svg>
      );
    }

    // Front View: Circular bangle with gold filigree & sky-blue gemstones + top/bottom clasps
    return (
      <svg
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        data-preview-category="bracelet"
        data-preview-slot="Front"
        className="w-full h-full"
      >
        <circle cx="32" cy="32" r="20.2" stroke="#E7CA82" strokeWidth="1.35" />
        <circle cx="32" cy="32" r="15.5" stroke="#E7CA82" strokeWidth="1.3" />
        {frontStoneAngles.map((deg, i) => {
          const rad = (deg * Math.PI) / 180;
          const cx = 32 + 18 * Math.cos(rad);
          const cy = 32 + 18 * Math.sin(rad);
          return (
            <ellipse
              key={i}
              cx={cx}
              cy={cy}
              rx="1.6"
              ry="2.6"
              transform={`rotate(${deg} ${cx} ${cy})`}
              fill="#3B82F6"
              fillOpacity="0.78"
              stroke="#E7CA82"
              strokeWidth="1"
            />
          );
        })}
        {/* Top (12 o'clock) & bottom (6 o'clock) hexagonal gold/blue stations */}
        {[12.5, 51.5].map((cy, idx) => (
          <g key={idx}>
            <rect
              x="27.2"
              y={cy - 2.6}
              width="9.6"
              height="5.2"
              rx="2"
              fill="#071833"
              stroke="#E7CA82"
              strokeWidth="1.35"
            />
            <ellipse
              cx="32"
              cy={cy}
              rx="3"
              ry="1.5"
              fill="#60A5FA"
              fillOpacity="0.85"
              stroke="#93C5FD"
              strokeWidth="0.7"
            />
          </g>
        ))}
      </svg>
    );
  }

  if (cat === 'nose-pin') {
    if (slotName === 'Side') {
      return (
        <svg
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
          data-preview-category="nose-pin"
          data-preview-slot="Side"
          className="w-full h-full"
        >
          {/* Dashed woman side profile silhouette with hair bun */}
          <path
            d="M27 13C35 12 43 16 45 23C48 23.5 50.5 26 50 29.5C49.5 32.5 47 34 45 34.5L43 44L44.5 51M24 51C24.5 47 24.5 44.5 22.5 44C19.5 43.5 18 41.5 18.5 39.5L17.5 37.8L18.5 36.2L15.2 33.8C14.2 33 14.2 32 15.2 30.8L18 27C18.5 21 21 15 27 13Z"
            stroke="#60A5FA"
            strokeWidth="1.2"
            strokeDasharray="2.8 2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M26 14C26 20 29 24 34 26M34 29C35.5 29 36.5 30.5 36 32.5C35.5 34 34 34.5 33 34"
            stroke="#60A5FA"
            strokeOpacity="0.8"
            strokeWidth="1.1"
            strokeDasharray="2.5 2"
            strokeLinecap="round"
          />
          {/* Gold nose hoop with pearl on side nostril */}
          <circle cx="21.8" cy="34.2" r="3.6" stroke="#E7CA82" strokeWidth="1.5" />
          <circle cx="24" cy="36.8" r="1.35" fill="#F8FAFC" stroke="#E7CA82" strokeWidth="0.7" />
        </svg>
      );
    }

    if (slotName === 'Back') {
      return (
        <svg
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
          data-preview-category="nose-pin"
          data-preview-slot="Back"
          className="w-full h-full"
        >
          {/* Dashed close-up nose profile & nostril curve */}
          <path
            d="M31 12C27.5 21 22 29 17.5 34.5C15.5 37 16.5 39.5 19.5 40.5C22.5 41.2 26 40.8 28 40L27 46C28 49 27.5 52 26 54"
            stroke="#60A5FA"
            strokeWidth="1.25"
            strokeDasharray="3 2.3"
            strokeLinecap="round"
          />
          <path
            d="M22.5 36.5C25.5 35.8 29 37 31 39M38.5 31.5C40.5 34.5 40.5 38.5 38 41.5"
            stroke="#60A5FA"
            strokeOpacity="0.8"
            strokeWidth="1.15"
            strokeDasharray="2.6 2"
            strokeLinecap="round"
          />
          {/* Close-up gold C-hoop with upper ball clasp & twin bottom pearls */}
          <path
            d="M28.5 24.5C34.5 23.5 38 27.5 37.6 33.5C37.2 39.5 32 42.5 26.5 40.2C24.2 39.2 22.8 37.5 22.2 35.5"
            stroke="#E7CA82"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <circle cx="28.2" cy="24.6" r="2.2" fill="#E7CA82" stroke="#F6E5B5" strokeWidth="0.6" />
          <circle cx="31.2" cy="40.5" r="2.1" fill="#F8FAFC" stroke="#E7CA82" strokeWidth="0.85" />
          <circle cx="34.8" cy="38.2" r="2.1" fill="#F8FAFC" stroke="#E7CA82" strokeWidth="0.85" />
        </svg>
      );
    }

    // Front View: Dashed front-facing head silhouette with gold hoop + pearl on nostril
    return (
      <svg
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        data-preview-category="nose-pin"
        data-preview-slot="Front"
        className="w-full h-full"
      >
        <path
          d="M20 26C19.5 18 24.5 13 32 13C39.5 13 44.5 18 44 26M20 26C17.5 26 17.5 31.5 20 32.5C21 38.5 26 43 32 43C38 43 43 38.5 44 32.5C46.5 31.5 46.5 26 44 26"
          stroke="#60A5FA"
          strokeWidth="1.2"
          strokeDasharray="2.8 2.2"
          strokeLinecap="round"
        />
        <path
          d="M32 13C31 18 27 22 20.5 23.5M32 13C33 18 37 22 43.5 23.5M26.5 42V46.5C24 49 20.5 50.5 16.5 51.5M37.5 42V46.5C40 49 43.5 50.5 47.5 51.5"
          stroke="#60A5FA"
          strokeOpacity="0.85"
          strokeWidth="1.15"
          strokeDasharray="2.8 2.2"
          strokeLinecap="round"
        />
        <path d="M29.5 33.5C30.8 34.4 33.2 34.4 34.5 33.5" stroke="#60A5FA" strokeWidth="1.15" strokeLinecap="round" />
        {/* Gold nose hoop worn on nostril */}
        <circle cx="36.2" cy="34.2" r="3.4" stroke="#E7CA82" strokeWidth="1.5" />
        <circle cx="38.2" cy="36.6" r="1.3" fill="#F8FAFC" stroke="#E7CA82" strokeWidth="0.7" />
      </svg>
    );
  }

  if (cat === 'gents-stud') {
    const sparklingStud = (cx, cy) => (
      <g>
        <circle cx={cx} cy={cy} r="4.5" fill="#fde68a" fillOpacity="0.32" />
        <circle cx={cx} cy={cy} r="2.8" fill="#ffffff" stroke="#E7CA82" strokeWidth="1.25" />
        <path
          d={`M ${cx} ${cy - 4.4} L ${cx + 0.85} ${cy - 0.85} L ${cx + 4.4} ${cy} L ${cx + 0.85} ${cy + 0.85} L ${cx} ${cy + 4.4} L ${cx - 0.85} ${cy + 0.85} L ${cx - 4.4} ${cy} L ${cx - 0.85} ${cy - 0.85} Z`}
          fill="#ffffff"
        />
        <path
          d={`M ${cx - 1.6} ${cy - 1.6} L ${cx + 1.6} ${cy + 1.6} M ${cx + 1.6} ${cy - 1.6} L ${cx - 1.6} ${cy + 1.6}`}
          stroke="#93C5FD"
          strokeWidth="0.65"
        />
      </g>
    );

    if (slotName === 'Back') {
      return (
        <svg
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
          data-preview-category="gents-stud"
          data-preview-slot="Back"
          className="w-full h-full"
        >
          {/* Rear dashed neck, nape hairline & ear on left */}
          <path
            d="M27.5 13C29.8 18 30 22.5 28.5 26.8M20.5 31C19 35 21.5 41.5 25 44C27 45.5 27 49 25 52M16.5 47.5H24.5"
            stroke="#60A5FA"
            strokeWidth="1.25"
            strokeDasharray="2.8 2.2"
            strokeLinecap="round"
          />
          <path
            d="M23.2 30.8C26.5 26.8 31.2 29.2 30.8 35C30.2 39.8 27.6 41.8 26 42.8"
            stroke="#60A5FA"
            strokeWidth="1.25"
            strokeLinecap="round"
          />
          {/* Crisp gold stud post, stopper disc & butterfly push-back clutch */}
          <line x1="30.8" y1="29.5" x2="30.8" y2="40.5" stroke="#E7CA82" strokeWidth="2.1" strokeLinecap="round" />
          <line x1="30.8" y1="35" x2="48" y2="35" stroke="#E7CA82" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="39" cy="31.5" r="2.9" stroke="#E7CA82" strokeWidth="1.5" />
          <circle cx="39" cy="38.5" r="2.9" stroke="#E7CA82" strokeWidth="1.5" />
        </svg>
      );
    }

    if (slotName === 'Side') {
      return (
        <svg
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
          data-preview-category="gents-stud"
          data-preview-slot="Side"
          className="w-full h-full"
        >
          {/* Crisp left-facing boy side profile: swept hair crest, nose, lips, jawline & ear */}
          <path
            d="M19.2 23.2C18.5 18.2 21.8 13.5 28.5 12.2C36 11 43.8 14 47.2 20.8C49.5 25.2 49.5 31.5 46.5 38L46.2 48.5M23.5 52C24 47.5 23.5 45 20.5 44.5C18 44 17.2 42 17.8 40L17 38.2L18 36.6L14.6 33.8C13.6 32.8 13.8 31.6 15.2 29.8L19.2 23.2Z"
            stroke="#60A5FA"
            strokeWidth="1.25"
            strokeDasharray="2.8 2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Short side hair hairline, brow line & ear contour */}
          <path
            d="M21.5 22.8C24.8 19.8 30 19.2 33.8 22.8L35 28M34.5 29.2C37.2 27.5 40.5 29.2 40.2 33.5C39.8 36.5 37.8 38.2 35.8 38.2M23.5 44.2C27.5 44.2 32 42.2 35 38.5"
            stroke="#60A5FA"
            strokeOpacity="0.88"
            strokeWidth="1.15"
            strokeDasharray="2.4 1.9"
            strokeLinecap="round"
          />
          {sparklingStud(37.2, 35.8)}
        </svg>
      );
    }

    // Front View: Distinct boy face contour + styled short hair hairline + sparkling diamond stud
    return (
      <svg
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        data-preview-category="gents-stud"
        data-preview-slot="Front"
        className="w-full h-full"
      >
        {/* Top styled boy hair crest + ears + tapered male jawline & neck */}
        <path
          d="M17.8 25.8C17.2 19 20.5 14 26 12.6C29.5 11.6 34.5 11.6 38 12.6C43.5 14 46.8 19 46.2 25.8M18.2 25.8C15.5 26 15.5 32.5 18.5 34C19.5 40.8 25.2 46.5 32 46.5C38.8 46.5 44.5 40.8 45.5 34C48.5 32.5 48.5 26 45.8 25.8"
          stroke="#60A5FA"
          strokeWidth="1.25"
          strokeDasharray="2.8 2.1"
          strokeLinecap="round"
        />
        {/* Forehead hairline wave & neck */}
        <path
          d="M19.5 24.5C20 20.5 23.2 18.2 27.2 19C29.8 19.5 31 20.8 32 20.8C33 20.8 34.2 19.5 36.8 19C40.8 18.2 44 20.5 44.5 24.5M26 45.5V50.5M38 45.5V50.5"
          stroke="#60A5FA"
          strokeOpacity="0.88"
          strokeWidth="1.15"
          strokeDasharray="2.5 2"
          strokeLinecap="round"
        />
        {sparklingStud(44.8, 35.8)}
      </svg>
    );
  }

  if (cat === 'earrings') {
    const dashedEar = (
      <>
        <path
          d="M23.5 23.5C23.5 14 33 10.5 39.5 15.5C44.5 19.5 43.5 28.5 39 34.5C37 37.2 36.2 40 34 42C31.2 44.2 26.8 42.5 26 39"
          stroke="#60A5FA"
          strokeWidth="1.2"
          strokeDasharray="2.8 2.2"
          strokeLinecap="round"
        />
        <path
          d="M28 24.5C29.5 19 35.5 17.5 37.5 21.5C39 24.8 36 28.5 33.5 30.5C31.5 32 32.5 35.5 29.5 36.5"
          stroke="#60A5FA"
          strokeOpacity="0.8"
          strokeWidth="1.15"
          strokeDasharray="2.6 2"
          strokeLinecap="round"
        />
      </>
    );

    if (slotName === 'Back') {
      return (
        <svg
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
          data-preview-category="earrings"
          data-preview-slot="Back"
          className="w-full h-full"
        >
          {/* Rear dashed ear outline + hint of front drop below */}
          <path
            d="M36.5 21.5C36.5 14 29 11 23 15.5C18 19.5 19 28.5 23.5 34.5C25.5 37.2 26 40 28.5 41.8C31.5 44 35.8 42.5 36.5 38.5"
            stroke="#60A5FA"
            strokeWidth="1.2"
            strokeDasharray="2.8 2.2"
            strokeLinecap="round"
          />
          <circle cx="32" cy="40.5" r="2" stroke="#60A5FA" strokeOpacity="0.7" strokeWidth="1" strokeDasharray="2 1.8" />
          <path
            d="M32 43.2C35.2 46.8 36.5 51.2 32 54.5C27.5 51.2 28.8 46.8 32 43.2Z"
            stroke="#60A5FA"
            strokeOpacity="0.7"
            strokeWidth="1.05"
            strokeDasharray="2.4 2"
          />
          {/* Prominent horizontal gold post & butterfly push-back clutch */}
          <line x1="25" y1="29" x2="41.5" y2="29" stroke="#E7CA82" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="31.5" cy="26" r="2.7" stroke="#E7CA82" strokeWidth="1.4" />
          <circle cx="31.5" cy="32" r="2.7" stroke="#E7CA82" strokeWidth="1.4" />
          <line x1="27.2" y1="24" x2="27.2" y2="34" stroke="#E7CA82" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    }

    if (slotName === 'Side') {
      return (
        <svg
          viewBox="0 0 64 64"
          fill="none"
          aria-hidden="true"
          data-preview-category="earrings"
          data-preview-slot="Side"
          className="w-full h-full"
        >
          {dashedEar}
          {/* Stud on lobe */}
          <circle cx="29.5" cy="39" r="2.1" fill="#071833" stroke="#E7CA82" strokeWidth="1.35" />
          <line x1="29.5" y1="41.1" x2="29.5" y2="43.8" stroke="#E7CA82" strokeWidth="1.2" />
          {/* 3/4 angled side teardrop filigree drop */}
          <path
            d="M29.5 43.8C32.4 47.2 33.4 51.6 30.2 54.4C26.5 53.8 25.4 49 29.5 43.8Z"
            fill="#071833"
            stroke="#E7CA82"
            strokeWidth="1.35"
            strokeLinejoin="round"
          />
          <path
            d="M29.4 46C30.8 48.2 31.2 51.2 29.8 53"
            stroke="#E7CA82"
            strokeOpacity="0.8"
            strokeWidth="1"
            strokeLinecap="round"
          />
        </svg>
      );
    }

    // Front View: Dashed ear contour + gold teardrop filigree earring on earlobe
    return (
      <svg
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        data-preview-category="earrings"
        data-preview-slot="Front"
        className="w-full h-full"
      >
        {dashedEar}
        <circle cx="29.5" cy="39" r="2.2" fill="#071833" stroke="#E7CA82" strokeWidth="1.4" />
        <line x1="29.5" y1="41.2" x2="29.5" y2="43.8" stroke="#E7CA82" strokeWidth="1.2" />
        <path
          d="M29.5 43.8C33.4 47.4 34.4 52 29.5 54.8C24.6 52 25.6 47.4 29.5 43.8Z"
          fill="#071833"
          stroke="#E7CA82"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <ellipse cx="29.5" cy="50" rx="1.7" ry="2.5" stroke="#E7CA82" strokeWidth="1" strokeDasharray="1.6 1.2" />
      </svg>
    );
  }

  // Maang Tikka: Front (open teardrop with inner gem & 7-petal fan), Side (curved side profile), Back (reverse plate & 7-petal fan)
  const tikkaFanAngles = [-78, -52, -26, 0, 26, 52, 78];
  const tikkaHookAndChain = (
    <>
      <path
        d="M30 14.5C29.5 11.2 31.8 9.2 33.8 10.6C35.2 11.6 34.4 13.8 32 15.2V17"
        stroke="#7DD3FC"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      {[19, 23.2, 27.4, 31.6].map((cy, idx) => (
        <ellipse
          key={idx}
          cx="32"
          cy={cy}
          rx="1.25"
          ry="1.8"
          stroke="#7DD3FC"
          strokeWidth="1.15"
        />
      ))}
    </>
  );

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      data-preview-category={cat}
      data-preview-slot={slotName}
      className="w-full h-full"
    >
      {cat === 'maang-tikka' && slotName === 'Side' && (
        <>
          {tikkaHookAndChain}
          <path
            d="M32 33.5C28 38.2 26.8 43.5 30 49.5C32.2 46.8 33.5 41.2 32 33.5Z"
            stroke="#7DD3FC"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <path d="M30.2 37.5C29 40.5 29 43.8 30.2 46.5" stroke="#60A5FA" strokeOpacity="0.8" strokeWidth="1" />
          {[39.5, 44.5, 49.8].map((cy, i) => (
            <ellipse
              key={i}
              cx={33.2 - i * 0.7}
              cy={cy}
              rx="1.35"
              ry="1.85"
              transform={`rotate(${-14 + i * 10} ${33.2 - i * 0.7} ${cy})`}
              stroke="#7DD3FC"
              strokeWidth="1.05"
            />
          ))}
        </>
      )}
      {cat === 'maang-tikka' && slotName !== 'Side' && (
        <>
          {tikkaHookAndChain}
          {/* Teardrop pendant body */}
          <path
            d="M32 33.5C36.8 38.5 38.2 43.8 32 47C25.8 43.8 27.2 38.5 32 33.5Z"
            stroke="#7DD3FC"
            strokeWidth="1.25"
            strokeLinejoin="round"
          />
          {slotName === 'Front' && (
            <>
              <path
                d="M32 35.8C34.8 39.2 35.6 42.6 32 44.6C28.4 42.6 29.2 39.2 32 35.8Z"
                stroke="#93C5FD"
                strokeWidth="1.05"
                strokeLinejoin="round"
              />
              <path
                d="M32 34.4C35.8 38.6 36.8 43 32 45.8C27.2 43 28.2 38.6 32 34.4Z"
                stroke="#60A5FA"
                strokeOpacity="0.7"
                strokeWidth="0.9"
                strokeDasharray="1.2 1.2"
              />
            </>
          )}
          {/* 7 fanning petal drops along the bottom arc */}
          {tikkaFanAngles.map((deg, idx) => (
            <g key={idx} transform={`rotate(${deg} 32 41.8)`}>
              <path
                d="M32 47.4C33.4 49.4 33.6 51.4 32 52.6C30.4 51.4 30.6 49.4 32 47.4Z"
                stroke="#7DD3FC"
                strokeWidth="1.1"
                strokeLinejoin="round"
              />
            </g>
          ))}
        </>
      )}
    </svg>
  );
}

const TABS = [
  { id: 'products', label: 'Products & Images' },
  { id: 'genders', label: 'Genders' },
  { id: 'categories', label: 'Categories' },
  { id: 'mappings', label: 'Gender-Category Mappings' },
  { id: 'subcategories', label: 'Subcategories' },
  { id: 'metals', label: 'Metal Types' },
];

export default function CatalogAdmin({ onCatalogMutated, onTryProduct }) {
  const [activeTab, setActiveTab] = useState('products');
  const [banner, setBanner] = useState(null); // { type: 'success' | 'error', text }
  const [formNotice, setFormNotice] = useState(null); // { type: 'success' | 'error', text }
  const [busy, setBusy] = useState(false);

  // Reference datasets
  const [genders, setGenders] = useState([]);
  const [categories, setCategories] = useState([]);
  const [genderCategories, setGenderCategories] = useState([]);
  const [subCategories, setSubCategories] = useState([]);
  const [metalTypes, setMetalTypes] = useState([]);

  // Products state
  const [products, setProducts] = useState([]);
  const [pagination, setPagination] = useState({
    pageNumber: 1,
    pageSize: 5,
    totalRecords: 0,
    totalPages: 1,
  });
  const [productFilters, setProductFilters] = useState({
    search: '',
    genderId: '',
    categoryId: '',
    pageNumber: 1,
    pageSize: 5,
  });
  const [editingProductId, setEditingProductId] = useState(null);
  const [productForm, setProductForm] = useState({
    genderId: '',
    categoryId: '',
    genderCategoryId: '',
    subCategoryId: '',
    productName: '',
    itemCode: '',
    metalType: '',
    description: '',
  });
  const [formFiles, setFormFiles] = useState([]);
  const [formPrimaryIndex, setFormPrimaryIndex] = useState(0);
  const [formRemoveBg, setFormRemoveBg] = useState(true);
  const [isDragOverForm, setIsDragOverForm] = useState(false);
  const formUploadInputRef = useRef(null);

  // ProductImages drawer/panel state
  const [imageManagerProduct, setImageManagerProduct] = useState(null);
  const [productImages, setProductImages] = useState([]);
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [uploadActionMode, setUploadActionMode] = useState(null); // 'remove' | 'keep' | null
  const [brokenImageIds, setBrokenImageIds] = useState({});
  const uploadInputRef = useRef(null);
  const editFormRef = useRef(null);
  const imageDrawerRef = useRef(null);

  const formFilePreviews = useMemo(
    () =>
      formFiles.map((file, idx) => ({
        name: file.name,
        sizeKb: Math.max(1, Math.round(file.size / 1024)),
        viewLabel: getViewLabel(idx),
        url: URL.createObjectURL(file),
      })),
    [formFiles]
  );

  useEffect(() => {
    return () => {
      formFilePreviews.forEach((item) => URL.revokeObjectURL(item.url));
    };
  }, [formFilePreviews]);

  const selectedFilePreviews = useMemo(
    () =>
      selectedFiles.map((file, idx) => ({
        name: file.name,
        sizeKb: Math.max(1, Math.round(file.size / 1024)),
        viewLabel: getViewLabel(idx, productImages.length),
        url: URL.createObjectURL(file),
      })),
    [selectedFiles, productImages.length]
  );

  useEffect(() => {
    return () => {
      selectedFilePreviews.forEach((item) => URL.revokeObjectURL(item.url));
    };
  }, [selectedFilePreviews]);

  // Genders form & preview categories
  const [editingGenderId, setEditingGenderId] = useState(null);
  const [genderName, setGenderName] = useState('');
  const [genderMappedCategories, setGenderMappedCategories] = useState(null);

  // Categories form
  const [editingCategoryId, setEditingCategoryId] = useState(null);
  const [categoryForm, setCategoryForm] = useState({
    categoryName: '',
    description: '',
  });

  // GenderCategory mapping form
  const [mappingForm, setMappingForm] = useState({
    genderId: '',
    categoryId: '',
  });

  // Subcategories form (e.g. Female -> Earrings -> Helix / Upper Lobe / Lobe)
  const [editingSubCategoryId, setEditingSubCategoryId] = useState(null);
  const [subCategoryForm, setSubCategoryForm] = useState({
    genderCategoryId: '',
    subCategoryName: '',
    description: '',
  });

  // MetalTypes form
  const [editingMetalId, setEditingMetalId] = useState(null);
  const [metalName, setMetalName] = useState('');

  const showSuccess = (text) => setBanner({ type: 'success', text });
  const showError = (err) =>
    setBanner({
      type: 'error',
      text: err?.message || 'Operation failed. Verify TryonBackend is running.',
    });

  const loadReferenceData = useCallback(async () => {
    try {
      const [gList, cList, gcList, mList, scList] = await Promise.all([
        gendersApi.getAll(),
        categoriesApi.getAll(),
        genderCategoriesApi.getAll(),
        metalTypesApi.getAll(),
        subCategoriesApi.getAll().catch(() => []),
      ]);
      setGenders(gList || []);
      setCategories(cList || []);
      setGenderCategories(gcList || []);
      setMetalTypes(mList || []);
      setSubCategories(Array.isArray(scList) ? scList : scList?.data || []);
    } catch (err) {
      showError(err);
    }
  }, []);

  const loadProducts = useCallback(async () => {
    try {
      const res = await productsApi.getAll({
        search: productFilters.search,
        genderId: productFilters.genderId ? Number(productFilters.genderId) : undefined,
        categoryId: productFilters.categoryId ? Number(productFilters.categoryId) : undefined,
        pageNumber: productFilters.pageNumber,
        pageSize: productFilters.pageSize || 5,
      });
      setProducts(res?.data || []);
      if (res?.pagination) {
        setPagination(res.pagination);
      }
    } catch (err) {
      showError(err);
    }
  }, [productFilters]);

  useEffect(() => {
    loadReferenceData();
  }, [loadReferenceData]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const refreshAll = async () => {
    await Promise.all([loadReferenceData(), loadProducts()]);
    onCatalogMutated?.();
  };

  const resetProductForm = () => {
    setEditingProductId(null);
    setProductForm({
      genderId: '',
      categoryId: '',
      genderCategoryId: '',
      subCategoryId: '',
      productName: '',
      itemCode: '',
      metalType: '',
      description: '',
    });
    setFormFiles([]);
    setFormPrimaryIndex(0);
    if (formUploadInputRef.current) {
      formUploadInputRef.current.value = '';
    }
  };

  const handleQueueFiles = (fileList, target) => {
    const { valid, invalid } = validateImageFiles(fileList);
    if (invalid.length > 0) {
      const msg = invalid.join(' ');
      setBanner({ type: 'error', text: msg });
      if (target === 'form') {
        setFormNotice({ type: 'error', text: msg });
      }
    }
    if (target === 'form') {
      setFormFiles((prev) => [...prev, ...valid]);
    } else {
      setSelectedFiles((prev) => [...prev, ...valid]);
    }
  };

  // --- Product handlers ---
  const showFormFeedback = (type, text) => {
    setBanner({ type, text });
    setFormNotice({ type, text });
  };

  const handleProductSubmit = async (e) => {
    e.preventDefault();
    setFormNotice(null);

    const missingFields = [];
    if (!productForm.genderId) missingFields.push('Gender');
    if (!productForm.categoryId) missingFields.push('Category');
    if (!productForm.metalType.trim()) missingFields.push('Metal Type');
    if (!productForm.productName.trim()) missingFields.push('Product Name');
    if (!productForm.itemCode.trim()) missingFields.push('Item Code');

    if (missingFields.length > 0) {
      showFormFeedback(
        'error',
        `Please fill in required field(s): ${missingFields.join(', ')}.`
      );
      return;
    }

    if (!productForm.genderCategoryId) {
      showFormFeedback(
        'error',
        'Select a valid Gender and Category before saving the product.'
      );
      return;
    }

    setBusy(true);
    let createdDuringSubmit = false;
    let savedProductId = editingProductId;
    let savedSummary = {
      productId: editingProductId,
      productName: productForm.productName.trim(),
      itemCode: productForm.itemCode.trim(),
    };

    try {
      const payload = {
        genderCategoryId: Number(productForm.genderCategoryId),
        subCategoryId: productForm.subCategoryId
          ? Number(productForm.subCategoryId)
          : null,
        productName: productForm.productName.trim(),
        itemCode: productForm.itemCode.trim(),
        metalType: productForm.metalType.trim(),
        description: productForm.description.trim() || null,
      };

      if (editingProductId) {
        const updated = await productsApi.update(editingProductId, payload);
        savedProductId = updated?.productId || editingProductId;
        savedSummary = {
          productId: savedProductId,
          productName: updated?.productName || payload.productName,
          itemCode: updated?.itemCode || payload.itemCode,
        };
      } else {
        const created = await productsApi.create(payload);
        createdDuringSubmit = Boolean(created?.productId);
        savedProductId = created?.productId;
        savedSummary = {
          productId: savedProductId,
          productName: created?.productName || payload.productName,
          itemCode: created?.itemCode || payload.itemCode,
        };
      }

      if (savedProductId && formFiles.length > 0) {
        const uploaded = await productImagesApi.upload(savedProductId, formFiles, {
          removeBg: formRemoveBg,
        });
        const chosen = uploaded?.[formPrimaryIndex];
        if (chosen && !chosen.isPrimary) {
          await productImagesApi.setPrimary(savedProductId, chosen.imageId);
        }
        const imgs = await productImagesApi.getByProduct(savedProductId);
        setImageManagerProduct(savedSummary);
        setProductImages(Array.isArray(imgs) ? imgs : []);
      }

      showFormFeedback(
        'success',
        editingProductId
          ? 'Product updated successfully.'
          : formFiles.length > 0
          ? formRemoveBg
            ? `Product created with ${formFiles.length} transparent PNG image(s) (background auto-removed).`
            : `Product created with ${formFiles.length} original image(s) (background kept).`
          : 'Product created successfully.'
      );
      resetProductForm();
      await refreshAll();
    } catch (err) {
      const errText =
        err?.message || 'Operation failed. Verify TryonBackend is running.';
      if (createdDuringSubmit && savedProductId) {
        // Prevent duplicate 409 ItemCode error if user fixes the image and clicks submit again
        setEditingProductId(savedProductId);
        setImageManagerProduct(savedSummary);
        await refreshAll();
        showFormFeedback(
          'error',
          `Product "${savedSummary.productName}" (${savedSummary.itemCode}) was created, but image upload failed: ${errText}. Adjust the image(s) and click Update Product.`
        );
      } else if (editingProductId && err?.status === 404) {
        setEditingProductId(null);
        setImageManagerProduct(null);
        await refreshAll();
        showFormFeedback(
          'error',
          `This product is no longer active or could not be found. Switched to Add New Product—click Create Product to save it.`
        );
      } else {
        showFormFeedback('error', errText);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeactivateProduct = async (productId) => {
    setBusy(true);
    try {
      await productsApi.remove(productId);
      showSuccess('Product deactivated.');
      if (editingProductId === productId) {
        resetProductForm();
        setFormNotice(null);
      }
      if (imageManagerProduct?.productId === productId) {
        setImageManagerProduct(null);
      }
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  // --- ProductImages handlers ---
  const openImageManager = async (product, { scroll = false } = {}) => {
    setImageManagerProduct(product);
    setProductImages(Array.isArray(product?.images) ? product.images : []);
    setSelectedFiles([]);
    setBrokenImageIds({});
    if (uploadInputRef.current) {
      uploadInputRef.current.value = '';
    }
    if (scroll) {
      setTimeout(() => {
        imageDrawerRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
      }, 60);
    }
    try {
      const imgs = await productImagesApi.getByProduct(product.productId);
      setProductImages(Array.isArray(imgs) ? imgs : []);
    } catch (err) {
      showError(err);
    }
  };

  const handleUploadImages = async (removeBg = true) => {
    if (!imageManagerProduct || selectedFiles.length === 0) return;
    setBusy(true);
    setUploadActionMode(removeBg ? 'remove' : 'keep');
    try {
      await productImagesApi.upload(imageManagerProduct.productId, selectedFiles, {
        removeBg,
      });
      setSelectedFiles([]);
      setBrokenImageIds({});
      if (uploadInputRef.current) {
        uploadInputRef.current.value = '';
      }
      const imgs = await productImagesApi.getByProduct(imageManagerProduct.productId);
      setProductImages(Array.isArray(imgs) ? imgs : []);
      showSuccess(
        removeBg
          ? 'Background removed automatically & transparent PNG uploaded.'
          : 'Original image(s) uploaded without background removal.'
      );
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
      setUploadActionMode(null);
    }
  };

  const handleSetPrimaryImage = async (imageId) => {
    const targetProductId = imageManagerProduct?.productId || editingProductId;
    if (!targetProductId) return;
    setBusy(true);
    try {
      await productImagesApi.setPrimary(targetProductId, imageId);
      const imgs = await productImagesApi.getByProduct(targetProductId);
      setProductImages(Array.isArray(imgs) ? imgs : []);
      showSuccess('Primary product image updated.');
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteImage = async (imageId) => {
    const targetProductId = imageManagerProduct?.productId || editingProductId;
    if (!targetProductId) return;
    setBusy(true);
    try {
      await productImagesApi.remove(targetProductId, imageId);
      const imgs = await productImagesApi.getByProduct(targetProductId);
      setProductImages(Array.isArray(imgs) ? imgs : []);
      showSuccess('Product image removed.');
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  // --- Genders handlers ---
  const handleGenderSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (editingGenderId) {
        await gendersApi.update(editingGenderId, { genderName });
        showSuccess('Gender updated.');
      } else {
        await gendersApi.create({ genderName });
        showSuccess('Gender created.');
      }
      setEditingGenderId(null);
      setGenderName('');
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleViewGenderCategories = async (gender) => {
    try {
      const list = await gendersApi.getCategories(gender.genderId);
      setGenderMappedCategories({ genderName: gender.genderName, items: list || [] });
    } catch (err) {
      showError(err);
    }
  };

  // --- Categories handlers ---
  const handleCategorySubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = {
        categoryName: categoryForm.categoryName.trim(),
        description: categoryForm.description.trim() || null,
      };
      if (editingCategoryId) {
        await categoriesApi.update(editingCategoryId, payload);
        showSuccess('Category updated.');
      } else {
        await categoriesApi.create(payload);
        showSuccess('Category created.');
      }
      setEditingCategoryId(null);
      setCategoryForm({ categoryName: '', description: '' });
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  // --- GenderCategory mapping handlers ---
  const handleMappingSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await genderCategoriesApi.create({
        genderId: Number(mappingForm.genderId),
        categoryId: Number(mappingForm.categoryId),
      });
      setMappingForm({ genderId: '', categoryId: '' });
      showSuccess('Gender-Category mapping saved.');
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  // --- Subcategories handlers ---
  const handleSubCategorySubmit = async (e) => {
    e.preventDefault();
    if (!subCategoryForm.genderCategoryId || !subCategoryForm.subCategoryName.trim()) {
      showError({ message: 'Please select a Gender-Category and enter a Subcategory Name.' });
      return;
    }
    setBusy(true);
    try {
      const payload = {
        genderCategoryId: Number(subCategoryForm.genderCategoryId),
        subCategoryName: subCategoryForm.subCategoryName.trim(),
        description: subCategoryForm.description.trim() || null,
      };
      if (editingSubCategoryId) {
        await subCategoriesApi.update(editingSubCategoryId, payload);
        showSuccess('Subcategory updated.');
      } else {
        await subCategoriesApi.create(payload);
        showSuccess('Subcategory created.');
      }
      setEditingSubCategoryId(null);
      setSubCategoryForm({ genderCategoryId: '', subCategoryName: '', description: '' });
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  // --- MetalTypes handlers ---
  const handleMetalSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (editingMetalId) {
        await metalTypesApi.update(editingMetalId, { metalName });
        showSuccess('Metal type updated.');
      } else {
        await metalTypesApi.create({ metalName });
        showSuccess('Metal type created.');
      }
      setEditingMetalId(null);
      setMetalName('');
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const activeGenders = genders.filter((g) => g.isActive);
  const activeCategories = categories.filter(
    (c) => c.isActive && !isExcludedCategoryName(c.categoryName)
  );
  const activeCategoryIds = new Set(activeCategories.map((c) => c.categoryId));
  const activeGenderCategories = genderCategories.filter(
    (gc) =>
      gc.isActive &&
      activeCategoryIds.has(gc.categoryId) &&
      !isExcludedCategoryName(gc.categoryName) &&
      isCategoryAllowedForAudience(gc.genderName, gc.categoryName)
  );
  const formCategoriesForGender = productForm.genderId
    ? activeGenderCategories.filter(
        (gc) => String(gc.genderId) === String(productForm.genderId)
      )
    : [];
  const filterCategoryIds =
    activeGenderCategories.length > 0
      ? new Set(
          activeGenderCategories
            .filter(
              (gc) =>
                !productFilters.genderId ||
                String(gc.genderId) === String(productFilters.genderId)
            )
            .map((gc) => gc.categoryId)
        )
      : null;
  const filterCategories = filterCategoryIds
    ? activeCategories.filter((c) => filterCategoryIds.has(c.categoryId))
    : activeCategories;
  const formSubCategoriesForGc = productForm.genderCategoryId
    ? subCategories.filter(
        (sc) =>
          sc.isActive !== false &&
          String(sc.genderCategoryId) === String(productForm.genderCategoryId)
      )
    : [];
  const activeSubCategories = subCategories.filter((sc) => sc.isActive !== false);
  const selectedFormCategoryName =
    formCategoriesForGender.find(
      (gc) => String(gc.categoryId) === String(productForm.categoryId)
    )?.categoryName ||
    activeCategories.find(
      (c) => String(c.categoryId) === String(productForm.categoryId)
    )?.categoryName ||
    '';

  const renderImageManagerPanel = () => {
    if (!imageManagerProduct) return null;
    return (
      <div
        ref={imageDrawerRef}
        className="mt-3 rounded-2xl bg-[#091933] text-white p-5 border border-gold-300/35 shadow-lg space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <p className="text-[11px] uppercase tracking-[0.16em] text-gold-300">
                ProductImages API
              </p>
              <span className="rounded-full bg-gold-400/20 border border-gold-300/50 px-2.5 py-0.5 text-[11px] font-semibold text-gold-200">
                Total Images: {productImages.length}
              </span>
            </div>
            <h3 className="text-base font-bold">
              Images for {imageManagerProduct.productName} ({imageManagerProduct.itemCode})
            </h3>
          </div>
          <div className="flex items-center gap-2">
            {onTryProduct && (
              <button
                type="button"
                onClick={() => onTryProduct(imageManagerProduct)}
                className="rounded-full px-3.5 py-1 text-xs font-semibold bg-gold-400 text-[#091933] hover:brightness-105"
              >
                Try On
              </button>
            )}
            <button
              type="button"
              onClick={() => setImageManagerProduct(null)}
              className="rounded-full px-3 py-1 text-xs bg-white/10 hover:bg-white/20"
            >
              Close
            </button>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={uploadInputRef}
              type="file"
              multiple
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              onChange={(e) => {
                handleQueueFiles(e.target.files, 'manager');
                e.target.value = '';
              }}
              className="text-xs text-slate-200 file:mr-3 file:rounded-full file:border-0 file:bg-gold-400 file:px-4 file:py-1.5 file:text-xs file:font-semibold file:text-[#091933]"
            />
            <button
              type="button"
              disabled={busy || selectedFiles.length === 0}
              onClick={() => handleUploadImages(true)}
              className="gold-shimmer-btn rounded-full px-5 py-1.5 text-xs font-semibold disabled:opacity-50"
            >
              <span className="relative z-10">
                {busy && uploadActionMode === 'remove'
                  ? 'Removing Background…'
                  : `Upload & Remove BG ${selectedFiles.length > 0 ? `(${selectedFiles.length})` : ''}`}
              </span>
            </button>
            <button
              type="button"
              disabled={busy || selectedFiles.length === 0}
              onClick={() => handleUploadImages(false)}
              className="rounded-full px-5 py-1.5 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/25 transition disabled:opacity-50"
            >
              {busy && uploadActionMode === 'keep'
                ? 'Uploading Original…'
                : `Upload Original (Don't Remove BG) ${selectedFiles.length > 0 ? `(${selectedFiles.length})` : ''}`}
            </button>
          </div>

          {selectedFilePreviews.length > 0 && (
            <div className="flex flex-wrap gap-2.5 pt-1">
              {selectedFilePreviews.map((preview, idx) => (
                <div
                  key={`${preview.name}-${idx}`}
                  className="w-24 rounded-xl bg-[#050F21] border border-gold-400/40 p-1.5 text-center"
                >
                  <img
                    src={preview.url}
                    alt={preview.name}
                    className="w-full h-14 object-contain rounded"
                  />
                  <p className="text-[10px] font-semibold text-gold-300 mt-1 truncate">
                    {preview.viewLabel}
                  </p>
                  <p className="text-[9.5px] text-gold-200 truncate">
                    {preview.name} ({preview.sizeKb} KB)
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="text-[10px] text-rose-300 hover:underline mt-0.5"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {productImages.length === 0 ? (
          <div className="rounded-xl bg-white/[0.04] border border-white/10 p-4 text-center text-xs text-slate-300">
            No uploaded images yet for {imageManagerProduct.productName} ({imageManagerProduct.itemCode}). Upload JPG, PNG, or WebP images above.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {productImages.map((img, idx) => {
              const isBroken = Boolean(brokenImageIds[img.imageId]);
              const viewTag = getViewLabel(idx);
              const fileName = (img.imagePath || '').split('/').pop() || img.imagePath;
              return (
                <div
                  key={img.imageId}
                  className={`rounded-xl p-3 border ${
                    img.isPrimary
                      ? 'bg-[#102A52] border-gold-300'
                      : 'bg-white/[0.04] border-white/10'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] mb-1.5">
                    <span className="font-semibold text-gold-200">
                      #{idx + 1} · {viewTag}
                    </span>
                    <span className="font-mono text-[10px] text-slate-300 truncate max-w-[140px]">
                      {fileName}
                    </span>
                  </div>
                  <div className="h-32 sm:h-36 rounded-lg bg-[#050F21] flex items-center justify-center overflow-hidden mb-2 p-2 text-center">
                    {isBroken ? (
                      <span className="text-[10px] text-amber-200">
                        Image file missing on server
                      </span>
                    ) : (
                      <img
                        src={resolveImageUrl(img.imagePath, img.imageId)}
                        alt={`${imageManagerProduct.productName} - ${viewTag}`}
                        onError={() =>
                          setBrokenImageIds((prev) => ({ ...prev, [img.imageId]: true }))
                        }
                        style={{
                          filter: 'brightness(1.14) contrast(1.10) saturate(1.12)',
                        }}
                        className="w-full h-full object-contain"
                      />
                    )}
                  </div>
                  <p className="text-[10.5px] text-slate-300 truncate mb-2" title={img.imagePath}>
                    {img.imagePath}
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    {img.isPrimary ? (
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-gold-300">
                        Primary
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSetPrimaryImage(img.imageId)}
                        className="text-[11px] text-gold-300 underline"
                      >
                        Set Primary
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteImage(img.imageId)}
                      className="text-[11px] text-rose-300 hover:underline"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="max-w-[1360px] mx-auto px-5 sm:px-10 py-6">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-gold-600 mb-1">
            TryonBackend Integration
          </p>
          <h1 className="font-sans text-[26px] sm:text-[34px] font-bold tracking-[-0.02em] text-[#091933]">
            Catalog &amp; Asset Manager
          </h1>
        </div>
      </div>

      {banner && (
        <div
          role="alert"
          className={`mb-5 rounded-xl px-4 py-3 text-xs sm:text-sm font-medium flex items-center justify-between gap-3 border ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-xs font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Module Tabs */}
      <div className="flex flex-wrap gap-2 mb-6">
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-full px-4 py-2 text-xs sm:text-sm font-semibold transition border ${
                isActive
                  ? 'bg-[#091933] text-gold-300 border-[#091933] shadow'
                  : 'bg-white text-[#091933] border-[#E2D6BE] hover:bg-ivory-200'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* 1. PRODUCTS & PRODUCT IMAGES */}
      {activeTab === 'products' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Product Create / Edit Form */}
          <form
            ref={editFormRef}
            noValidate
            onSubmit={handleProductSubmit}
            className="lg:col-span-5 rounded-2xl bg-[#091933] text-white p-5 border border-white/10 shadow-lg space-y-3.5 h-fit"
          >
            <h2 className="text-lg font-bold">
              {editingProductId ? 'Edit Product' : 'Add New Product'}
            </h2>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#C8B99B] mb-1">1. Gender *</label>
                <select
                  required
                  aria-label="Product Gender"
                  value={productForm.genderId}
                  onChange={(e) =>
                    setProductForm((prev) => ({
                      ...prev,
                      genderId: e.target.value,
                      categoryId: '',
                      genderCategoryId: '',
                      subCategoryId: '',
                    }))
                  }
                  className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
                >
                  <option value="">Select Gender</option>
                  {activeGenders.map((g) => (
                    <option key={g.genderId} value={g.genderId}>
                      {g.genderName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs text-[#C8B99B] mb-1">2. Category *</label>
                <select
                  required
                  aria-label="Product Category"
                  disabled={!productForm.genderId}
                  value={productForm.categoryId}
                  onChange={(e) => {
                    const selectedCatId = e.target.value;
                    const mapping = formCategoriesForGender.find(
                      (gc) => String(gc.categoryId) === selectedCatId
                    );
                    setProductForm((prev) => ({
                      ...prev,
                      categoryId: selectedCatId,
                      genderCategoryId: mapping ? String(mapping.genderCategoryId) : '',
                      subCategoryId: '',
                    }));
                  }}
                  className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white disabled:opacity-50"
                >
                  <option value="">
                    {productForm.genderId ? 'Select Category' : 'Select Gender first'}
                  </option>
                  {formCategoriesForGender.map((gc) => (
                    <option key={gc.genderCategoryId} value={gc.categoryId}>
                      {gc.categoryName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {formSubCategoriesForGc.length > 0 && (
              <div>
                <label className="block text-xs text-[#C8B99B] mb-1">
                  Subcategory (Optional)
                </label>
                <select
                  aria-label="Product Subcategory"
                  value={productForm.subCategoryId}
                  onChange={(e) =>
                    setProductForm((prev) => ({
                      ...prev,
                      subCategoryId: e.target.value,
                    }))
                  }
                  className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
                >
                  <option value="">No Subcategory (All)</option>
                  {formSubCategoriesForGc.map((sc) => (
                    <option key={sc.subCategoryId} value={sc.subCategoryId}>
                      {sc.subCategoryName}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#C8B99B] mb-1">3. Metal Type *</label>
                <select
                  required
                  aria-label="Product Metal Type"
                  value={productForm.metalType}
                  onChange={(e) =>
                    setProductForm((prev) => ({ ...prev, metalType: e.target.value }))
                  }
                  className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
                >
                  <option value="">Select Metal</option>
                  {metalTypes
                    .filter((m) => m.isActive)
                    .map((m) => (
                      <option key={m.metalTypeId} value={m.metalName}>
                        {m.metalName}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-xs text-[#C8B99B] mb-1">5. Item Code *</label>
                <input
                  required
                  maxLength={100}
                  value={productForm.itemCode}
                  onChange={(e) =>
                    setProductForm((prev) => ({ ...prev, itemCode: e.target.value }))
                  }
                  placeholder="e.g., WNE003"
                  className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-[#C8B99B] mb-1">4. Product Name *</label>
              <input
                required
                maxLength={200}
                value={productForm.productName}
                onChange={(e) =>
                  setProductForm((prev) => ({ ...prev, productName: e.target.value }))
                }
                placeholder="e.g., Bridal Kundan Necklace"
                className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-[#C8B99B] mb-1">6. Description</label>
              <textarea
                rows={2}
                value={productForm.description}
                onChange={(e) =>
                  setProductForm((prev) => ({ ...prev, description: e.target.value }))
                }
                placeholder="Optional product description"
                className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
              />
            </div>

            <div className="relative pt-2 p-4 space-y-3.5">
              {/* Layer 1 (Back/Top Corner): Glowing gold jewellery emblem nestled along the top-right curve */}
              {(() => {
                const normalizedCornerCat = normalizePreviewCategory(selectedFormCategoryName);
                const cornerType =
                  normalizedCornerCat === 'nose-pin'
                    ? 'nose-pin'
                    : normalizedCornerCat === 'gents-stud'
                    ? 'gents-stud'
                    : normalizedCornerCat === 'earrings'
                    ? 'earrings'
                    : normalizedCornerCat === 'maang-tikka'
                    ? 'maang-tikka'
                    : normalizedCornerCat === 'gents-bracelet'
                    ? 'gents-bracelet'
                    : normalizedCornerCat === 'bracelet'
                    ? 'bracelet'
                    : normalizedCornerCat === 'chain'
                    ? 'chain'
                    : normalizedCornerCat === 'necklace'
                    ? 'necklace'
                    : 'ring';
                const nathPearls = [-5, 16, 37, 58, 79, 100, 121, 142];
                const jhumkaDropOffsets = [-7.5, -3.8, 0, 3.8, 7.5];
                const tikkaCornerFanAngles = [-82, -55, -28, 0, 28, 55, 82];
                const gentsBangleLinks = [
                  [28, 17, -14], [21.5, 19.5, -32], [15.5, 24.5, -58], [13.2, 32, -88],
                  [16.5, 39.5, -126], [23.2, 43.2, -162],
                  [56.8, 43.2, 162], [63.5, 39.5, 126], [66.8, 32, 88],
                  [64.5, 24.5, 58], [58.5, 19.5, 32], [52, 17, 14],
                ];
                const cubanChainLinks = [
                  [17, 10, 74], [18.4, 17, 68], [20.5, 24, 62], [23.2, 30.8, 52],
                  [26.8, 37.2, 42], [31.2, 42.6, 26], [36.8, 45.8, 8], [43.2, 45.8, -8],
                  [48.8, 42.6, -26], [53.2, 37.2, -42], [56.8, 30.8, -52], [59.5, 24, -62],
                  [61.6, 17, -68], [63, 10, -74],
                ];
                const bangleSideDiamonds = [
                  [17, 29, 2.2],
                  [22.5, 25.8, 2.5],
                  [29, 24.4, 2.7],
                  [35.5, 24.2, 2.8],
                  [52.5, 25.4, 2.8],
                  [58.5, 27.6, 2.6],
                  [63.5, 30.8, 2.3],
                ];
                const necklaceChainPts = [
                  [16, 6], [17.8, 10.5], [20, 15], [22.6, 19.2], [25.6, 23.2],
                  [29.2, 26.6], [33.4, 29.2], [38, 30.8], [43, 30.8], [47.8, 29.4],
                  [52.4, 27.2], [56.8, 24.2], [60.8, 20.6], [64.4, 16.6], [67.6, 12.2],
                ];
                return (
                  <svg
                    viewBox="0 0 80 80"
                    fill="none"
                    aria-hidden="true"
                    data-corner-emblem={cornerType}
                    className={`pointer-events-none absolute right-3.5 drop-shadow-[0_0_12px_rgba(250,214,120,0.68)] ${
                      cornerType !== 'ring'
                        ? 'top-2 z-[2] w-[72px] h-[72px]'
                        : 'top-1.5 z-0 w-[68px] h-[68px]'
                    }`}
                  >
                    <defs>
                      <radialGradient id="ringGlowAura" cx="50%" cy="52%" r="50%">
                        <stop offset="0%" stopColor="#fde68a" stopOpacity="0.45" />
                        <stop offset="60%" stopColor="#f59e0b" stopOpacity="0.14" />
                        <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
                      </radialGradient>
                      <linearGradient id="goldBandGrad" x1="16" y1="20" x2="64" y2="66" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="#fff3c4" />
                        <stop offset="45%" stopColor="#f5c962" />
                        <stop offset="100%" stopColor="#c78d24" />
                      </linearGradient>
                      <radialGradient id="nathPearlGrad" cx="35%" cy="32%" r="65%">
                        <stop offset="0%" stopColor="#ffffff" />
                        <stop offset="60%" stopColor="#f8f2e4" />
                        <stop offset="100%" stopColor="#cbb68d" />
                      </radialGradient>
                    </defs>
                    <circle cx="40" cy="40" r="34" fill="url(#ringGlowAura)" />
                    {cornerType === 'gents-bracelet' ? (
                      <g transform="translate(0, 12)">
                        {/* Rear box-clasp & tongue at 12 o'clock */}
                        <rect x="33.5" y="13" width="13" height="6.8" rx="1.6" fill="#091933" stroke="url(#goldBandGrad)" strokeWidth="2" />
                        <rect x="37" y="14.8" width="6" height="3.2" rx="0.8" fill="url(#goldBandGrad)" />
                        {/* Chunky 3D gold Cuban curb links wrapping left & right */}
                        {gentsBangleLinks.map(([cx, cy, rot], idx) => (
                          <g key={idx} transform={`rotate(${rot} ${cx} ${cy})`}>
                            <ellipse cx={cx} cy={cy} rx="5.6" ry="3.4" stroke="#9c6a17" strokeWidth="3.2" />
                            <ellipse cx={cx} cy={cy} rx="5.2" ry="3" stroke="url(#goldBandGrad)" strokeWidth="2.1" />
                            <path
                              d={`M ${cx - 3} ${cy - 2} Q ${cx} ${cy - 3.2} ${cx + 3} ${cy - 1.8}`}
                              stroke="#fff7d6"
                              strokeOpacity="0.72"
                              strokeWidth="0.9"
                              strokeLinecap="round"
                            />
                          </g>
                        ))}
                        {/* Central beveled polished gold ID plate at 6 o'clock */}
                        <rect
                          x="27.5"
                          y="37"
                          width="25"
                          height="14.5"
                          rx="3.2"
                          fill="#c78d24"
                          stroke="url(#goldBandGrad)"
                          strokeWidth="2.1"
                        />
                        <rect
                          x="30.5"
                          y="39.5"
                          width="19"
                          height="9.5"
                          rx="1.8"
                          fill="url(#goldBandGrad)"
                          stroke="#fff7d6"
                          strokeOpacity="0.7"
                          strokeWidth="0.85"
                        />
                        {/* Diagonal polish gleam across ID plate + corner sparkles */}
                        <path
                          d="M34 48L44 40.5"
                          stroke="#fffbeb"
                          strokeOpacity="0.6"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                        />
                        {[
                          [59, 19.5],
                          [49.5, 36.5],
                        ].map(([sx, sy], i) => (
                          <path
                            key={i}
                            d={`M ${sx} ${sy - 3.6} L ${sx + 0.9} ${sy - 0.9} L ${sx + 3.6} ${sy} L ${sx + 0.9} ${sy + 0.9} L ${sx} ${sy + 3.6} L ${sx - 0.9} ${sy + 0.9} L ${sx - 3.6} ${sy} L ${sx - 0.9} ${sy - 0.9} Z`}
                            fill="#fffbeb"
                          />
                        ))}
                      </g>
                    ) : cornerType === 'chain' ? (
                      <g transform="translate(0, 12)">
                        {/* Bold 3D gold Cuban curb chain U-loop */}
                        {cubanChainLinks.map(([cx, cy, rot], idx) => (
                          <g key={idx} transform={`rotate(${rot} ${cx} ${cy})`}>
                            <ellipse
                              cx={cx}
                              cy={cy}
                              rx="6.2"
                              ry="3.8"
                              stroke="#9c6a17"
                              strokeOpacity={idx === 0 || idx === cubanChainLinks.length - 1 ? 0.35 : 0.95}
                              strokeWidth="3.6"
                            />
                            <ellipse
                              cx={cx}
                              cy={cy}
                              rx="5.8"
                              ry="3.4"
                              stroke="url(#goldBandGrad)"
                              strokeOpacity={idx === 0 || idx === cubanChainLinks.length - 1 ? 0.38 : 0.98}
                              strokeWidth="2.4"
                            />
                            <path
                              d={`M ${cx - 3.6} ${cy - 2.4} Q ${cx} ${cy - 3.8} ${cx + 3.6} ${cy - 2.2}`}
                              stroke="#fff7d6"
                              strokeOpacity={idx === 0 || idx === cubanChainLinks.length - 1 ? 0.25 : 0.78}
                              strokeWidth="0.95"
                              strokeLinecap="round"
                            />
                          </g>
                        ))}
                        {/* Warm sparkle stars on left & right Cuban links */}
                        {[
                          [23, 27],
                          [56.5, 36],
                        ].map(([sx, sy], i) => (
                          <path
                            key={i}
                            d={`M ${sx} ${sy - 4.2} L ${sx + 1} ${sy - 1} L ${sx + 4.2} ${sy} L ${sx + 1} ${sy + 1} L ${sx} ${sy + 4.2} L ${sx - 1} ${sy + 1} L ${sx - 4.2} ${sy} L ${sx - 1} ${sy - 1} Z`}
                            fill="#fffbeb"
                          />
                        ))}
                      </g>
                    ) : cornerType === 'gents-stud' ? (
                      <g transform="translate(-1, 6) rotate(-14 40 42)">
                        {/* Gold stud stem, disc stopper & scrolled butterfly push-back clutch */}
                        <ellipse cx="48" cy="40" rx="4.8" ry="9.6" stroke="url(#goldBandGrad)" strokeWidth="2.3" fill="#b98322" fillOpacity="0.55" />
                        <line x1="34" y1="40" x2="66" y2="40" stroke="url(#goldBandGrad)" strokeWidth="3.3" strokeLinecap="round" />
                        <path
                          d="M53.5 31.5C53.5 25.5 61.5 25.5 61.5 32C61.5 35.5 57.5 37 54 37M53.5 48.5C53.5 54.5 61.5 54.5 61.5 48C61.5 44.5 57.5 43 54 43"
                          stroke="url(#goldBandGrad)"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                        />
                        {/* 3D sculpted 4-prong gold basket */}
                        <ellipse cx="29.5" cy="40" rx="12.2" ry="14.6" fill="#9c6a17" stroke="url(#goldBandGrad)" strokeWidth="2.5" />
                        <ellipse cx="25.8" cy="40" rx="11.6" ry="14" fill="#f8fafc" stroke="url(#goldBandGrad)" strokeWidth="1.9" />
                        {/* Crisp round-brilliant cut diamond crown & star facets */}
                        <polygon
                          points="25.8,26.8 33.4,30.6 36.6,40 33.4,49.4 25.8,53.2 18.2,49.4 15,40 18.2,30.6"
                          fill="#ffffff"
                          stroke="#cbd5e1"
                          strokeWidth="0.9"
                        />
                        <polygon
                          points="25.8,32.5 30.8,35.2 32.5,40 30.8,44.8 25.8,47.5 20.8,44.8 19.1,40 20.8,35.2"
                          fill="#f1f5f9"
                          stroke="#94a3b8"
                          strokeOpacity="0.65"
                          strokeWidth="0.7"
                        />
                        <path
                          d="M25.8 26.8L25.8 53.2M15 40L36.6 40M18.2 30.6L33.4 49.4M33.4 30.6L18.2 49.4"
                          stroke="#94a3b8"
                          strokeOpacity="0.6"
                          strokeWidth="0.75"
                        />
                        <circle cx="24" cy="36.2" r="2.2" fill="#ffffff" />
                        {/* 4 sculpted golden prong claws */}
                        {[
                          [17.8, 30],
                          [33.4, 30],
                          [17.8, 50],
                          [33.4, 50],
                        ].map(([px, py], i) => (
                          <circle key={i} cx={px} cy={py} r="2.2" fill="url(#goldBandGrad)" stroke="#fff3c4" strokeWidth="0.6" />
                        ))}
                        {/* Bright diamond sparkle stars */}
                        {[
                          [17, 29],
                          [32, 33],
                        ].map(([sx, sy], i) => (
                          <path
                            key={i}
                            d={`M ${sx} ${sy - 4.2} L ${sx + 0.9} ${sy - 0.9} L ${sx + 4.2} ${sy} L ${sx + 0.9} ${sy + 0.9} L ${sx} ${sy + 4.2} L ${sx - 0.9} ${sy + 0.9} L ${sx - 4.2} ${sy} L ${sx - 0.9} ${sy - 0.9} Z`}
                            fill="#ffffff"
                          />
                        ))}
                      </g>
                    ) : cornerType === 'necklace' ? (
                      <g transform="translate(0, 4)">
                        {/* Fine gold chain curve entering from upper-left to upper-right */}
                        <path
                          d="M 16 6 Q 37 41 68 12"
                          stroke="url(#goldBandGrad)"
                          strokeOpacity="0.55"
                          strokeWidth="1.2"
                          strokeLinecap="round"
                        />
                        {necklaceChainPts.map(([cx, cy], idx) => (
                          <ellipse
                            key={idx}
                            cx={cx}
                            cy={cy}
                            rx="2.1"
                            ry="1.3"
                            transform={`rotate(${idx < 7 ? 38 - idx * 4 : -12 - (idx - 7) * 4} ${cx} ${cy})`}
                            stroke="url(#goldBandGrad)"
                            strokeOpacity={idx === 0 || idx === necklaceChainPts.length - 1 ? 0.4 : 0.95}
                            strokeWidth="1.15"
                          />
                        ))}
                        {/* Pendant slightly angled along S-curve contour */}
                        <g transform="translate(2, 2) rotate(12 40 46)">
                          {/* Gold bail & jump ring */}
                          <path
                            d="M36.5 27.5H43.5L41.8 34.5H38.2L36.5 27.5Z"
                            fill="url(#goldBandGrad)"
                            stroke="#fff3c4"
                            strokeWidth="0.65"
                            strokeLinejoin="round"
                          />
                          <circle cx="40" cy="36" r="1.7" stroke="url(#goldBandGrad)" strokeWidth="1.3" />
                          {/* Open marquise-teardrop gold wire frame */}
                          <path
                            d="M40 37.8C48.8 43 52 50 48.2 57.5C45.5 62.2 42.2 64.8 40 66.2C37.8 64.8 34.5 62.2 31.8 57.5C28 50 31.2 43 40 37.8Z"
                            stroke="url(#goldBandGrad)"
                            strokeWidth="2.1"
                            strokeLinejoin="round"
                          />
                          {/* 4 delicate gold prong ticks */}
                          <path
                            d="M40 38.4V42.5M40 61.5V65.6M32 52.5H35.2M44.8 52.5H48"
                            stroke="#e6b756"
                            strokeWidth="1.1"
                            strokeLinecap="round"
                          />
                          {/* Faceted pear-cut white diamond */}
                          <path
                            d="M40 42.2C45 46.2 46.4 51.5 44.2 56.2C42.6 59.5 41 61 40 62C39 61 37.4 59.5 35.8 56.2C33.6 51.5 35 46.2 40 42.2Z"
                            fill="#f8fafc"
                            stroke="#cbd5e1"
                            strokeWidth="0.8"
                            strokeLinejoin="round"
                          />
                          <path
                            d="M40 42.2V62M35.5 51.8L40 54.4L44.5 51.8M37 47.2L40 54.4L43 47.2"
                            stroke="#94a3b8"
                            strokeOpacity="0.68"
                            strokeWidth="0.7"
                          />
                          <circle cx="38.8" cy="49" r="1.4" fill="#ffffff" />
                          {/* 4-point star sparkle on diamond upper-right edge */}
                          <path
                            d="M46.5 43.2L47.5 46.2L50.5 47.2L47.5 48.2L46.5 51.2L45.5 48.2L42.5 47.2L45.5 46.2Z"
                            fill="#fffbeb"
                          />
                        </g>
                      </g>
                    ) : cornerType === 'bracelet' ? (
                      <g transform="translate(0, 8) rotate(18 40 38)">
                        {/* Warm inner gold bangle wall */}
                        <ellipse
                          cx="40"
                          cy="40"
                          rx="27.5"
                          ry="13.8"
                          stroke="#9c6a17"
                          strokeWidth="7.5"
                        />
                        <ellipse
                          cx="40"
                          cy="39.5"
                          rx="26.8"
                          ry="12.6"
                          stroke="#b98322"
                          strokeWidth="2.4"
                        />
                        {/* Beveled outer polished gold cuff rim */}
                        <ellipse
                          cx="40"
                          cy="37"
                          rx="28"
                          ry="14.2"
                          stroke="url(#goldBandGrad)"
                          strokeWidth="7.6"
                        />
                        <path
                          d="M 14 34 C 22 23 58 23 66 34"
                          stroke="#fff7d6"
                          strokeOpacity="0.65"
                          strokeWidth="1.2"
                          strokeLinecap="round"
                        />
                        {/* Flush-set side diamonds along front outer band */}
                        {bangleSideDiamonds.map(([dx, dy, dr], idx) => (
                          <g key={idx}>
                            <circle cx={dx} cy={dy} r={dr} fill="#f8fafc" stroke="#c78d24" strokeWidth="0.7" />
                            <circle cx={dx} cy={dy} r={dr * 0.55} fill="#ffffff" />
                          </g>
                        ))}
                        {/* Central bezel-set solitaire diamond */}
                        <circle
                          cx="44"
                          cy="24.5"
                          r="5.6"
                          fill="#f8fafc"
                          stroke="url(#goldBandGrad)"
                          strokeWidth="1.9"
                        />
                        <path
                          d="M44 20.3L47.6 24.5L44 28.7L40.4 24.5Z"
                          fill="#ffffff"
                          stroke="#cbd5e1"
                          strokeWidth="0.7"
                        />
                        {/* Sparkle glint on central bezel */}
                        <path
                          d="M48.5 16.5L49.4 19.2L52.1 20.1L49.4 21L48.5 23.7L47.6 21L44.9 20.1L47.6 19.2Z"
                          fill="#fffbeb"
                        />
                      </g>
                    ) : cornerType === 'maang-tikka' ? (
                      <g transform="translate(0, 6) rotate(20 40 42)">
                        {/* Gold hair hook */}
                        <path
                          d="M45 19.5C44.5 14 44.5 8 40.5 7.5C36.8 7 35 11.5 36.8 15.5C37.6 17.4 39.2 18 40 19.5"
                          stroke="url(#goldBandGrad)"
                          strokeWidth="2.1"
                          strokeLinecap="round"
                        />
                        {/* 3 linked gold chain ovals */}
                        {[21.5, 26.2, 30.8].map((cy, idx) => (
                          <ellipse
                            key={idx}
                            cx="40"
                            cy={cy}
                            rx="1.9"
                            ry="2.6"
                            stroke="url(#goldBandGrad)"
                            strokeWidth="1.5"
                          />
                        ))}
                        {/* Teardrop gold frame */}
                        <path
                          d="M40 33C47.5 39.5 50 47.5 40 53.5C30 47.5 32.5 39.5 40 33Z"
                          fill="url(#goldBandGrad)"
                          stroke="#fff3c4"
                          strokeWidth="0.9"
                          strokeLinejoin="round"
                        />
                        {/* Central faceted pear-cut white diamond */}
                        <path
                          d="M40 37.2C44 41.2 45 45.8 40 49.4C35 45.8 36 41.2 40 37.2Z"
                          fill="#ffffff"
                          stroke="#cbd5e1"
                          strokeWidth="0.7"
                          strokeLinejoin="round"
                        />
                        <path
                          d="M40 37.2V49.4M36.8 43.2L40 45.2L43.2 43.2"
                          stroke="#94a3b8"
                          strokeOpacity="0.65"
                          strokeWidth="0.65"
                        />
                        {/* 7 fanning diamond-petal drops around bottom bezel */}
                        {tikkaCornerFanAngles.map((deg, idx) => (
                          <g key={idx} transform={`rotate(${deg} 40 45.5)`}>
                            <path
                              d="M40 54.4C42.3 57 42.6 60 40 62.2C37.4 60 37.7 57 40 54.4Z"
                              fill="#f8fafc"
                              stroke="url(#goldBandGrad)"
                              strokeWidth="1.2"
                              strokeLinejoin="round"
                            />
                            <circle cx="40" cy="63" r="0.95" fill="#fde68a" />
                          </g>
                        ))}
                      </g>
                    ) : cornerType === 'earrings' ? (
                      <g transform="translate(0, 8)">
                        {[26, 52].map((cx, pairIdx) => (
                          <g key={pairIdx}>
                            {/* Gold shepherd fish-hook wire */}
                            <path
                              d={`M ${cx + 5} 21 C ${cx + 2} 17 ${cx + 3} 12 ${cx + 1.5} 9 C ${cx} 6 ${cx - 4.5} 7.5 ${cx - 3} 12.5 C ${cx - 2} 15 ${cx} 16.5 ${cx} 19`}
                              stroke="url(#goldBandGrad)"
                              strokeWidth="1.8"
                              strokeLinecap="round"
                            />
                            <circle cx={cx} cy="19.8" r="1.7" fill="url(#goldBandGrad)" />
                            {/* Faceted diamond stud in gold bezel */}
                            <circle cx={cx} cy="25.5" r="4.2" fill="#f8fafc" stroke="url(#goldBandGrad)" strokeWidth="1.5" />
                            <path
                              d={`M ${cx - 2.6} 25.5 L ${cx} 22.8 L ${cx + 2.6} 25.5 L ${cx} 28.2 Z`}
                              fill="#ffffff"
                              stroke="#cbd5e1"
                              strokeWidth="0.6"
                            />
                            <circle cx={cx} cy="31.2" r="1.6" stroke="#f5c962" strokeWidth="1.2" />
                            {/* Domed gold Jhumka bell with specular highlight */}
                            <path
                              d={`M ${cx - 9.5} 45 C ${cx - 9} 36 ${cx - 4.5} 32.8 ${cx} 32.8 C ${cx + 4.5} 32.8 ${cx + 9} 36 ${cx + 9.5} 45 Z`}
                              fill="url(#goldBandGrad)"
                              stroke="#b47d1e"
                              strokeWidth="0.8"
                            />
                            <path
                              d={`M ${cx - 6.5} 41.5 C ${cx - 5.5} 37 ${cx - 2.5} 35 ${cx} 35`}
                              stroke="#fff7d6"
                              strokeOpacity="0.85"
                              strokeWidth="1.6"
                              strokeLinecap="round"
                            />
                            {/* Hem pearls / gold bead drops */}
                            {jhumkaDropOffsets.map((dx, dIdx) => (
                              <g key={dIdx}>
                                <circle cx={cx + dx} cy="46.2" r="1.75" fill="#fde68a" stroke="#b47d1e" strokeWidth="0.5" />
                                <line x1={cx + dx} y1="47.8" x2={cx + dx} y2="50.8" stroke="#e6b756" strokeWidth="0.9" />
                                <circle cx={cx + dx} cy="52" r="1.85" fill="#f5c962" stroke="#b47d1e" strokeWidth="0.55" />
                              </g>
                            ))}
                          </g>
                        ))}
                        {/* Sparkle glint on right Jhumka dome */}
                        <path
                          d="M61 38L62.1 41.2L65.2 42.2L62.1 43.2L61 46.4L59.9 43.2L56.8 42.2L59.9 41.2Z"
                          fill="#fffbeb"
                        />
                      </g>
                    ) : cornerType === 'nose-pin' ? (
                      <g transform="translate(0, 4)">
                        {/* Open gold C-hoop centered at (39, 34) */}
                        <path
                          d="M31.5 18.2A17.5 17.5 0 1 0 55.6 28.4"
                          stroke="url(#goldBandGrad)"
                          strokeWidth="4.2"
                          strokeLinecap="round"
                        />
                        <path
                          d="M31.8 19.3A16 16 0 1 0 54.4 28.8"
                          stroke="#fff7d6"
                          strokeOpacity="0.55"
                          strokeWidth="0.95"
                          strokeLinecap="round"
                        />
                        {/* Gold clasp ball at upper-left hoop tip */}
                        <circle
                          cx="31"
                          cy="17.8"
                          r="3.4"
                          fill="url(#goldBandGrad)"
                          stroke="#fff3c4"
                          strokeWidth="0.7"
                        />
                        {/* Pearl arc along lower-right outer edge */}
                        {nathPearls.map((deg, idx) => {
                          const rad = (deg * Math.PI) / 180;
                          const px = 39 + 21.8 * Math.cos(rad);
                          const py = 34 + 21.8 * Math.sin(rad);
                          return (
                            <g key={idx}>
                              <circle
                                cx={px}
                                cy={py}
                                r="2.75"
                                fill="url(#nathPearlGrad)"
                                stroke="#d4af63"
                                strokeWidth="0.6"
                              />
                            </g>
                          );
                        })}
                        {/* Bottom center hanging pearl drop */}
                        <path d="M39 55.5V60" stroke="#e6b756" strokeWidth="1.3" strokeLinecap="round" />
                        <circle
                          cx="39"
                          cy="62.2"
                          r="3"
                          fill="url(#nathPearlGrad)"
                          stroke="#d4af63"
                          strokeWidth="0.65"
                        />
                        {/* Sparkling faceted diamond in 6 gold prongs at upper-right opening */}
                        <circle cx="51" cy="21" r="7.5" fill="#ffffff" fillOpacity="0.94" stroke="#e6b756" strokeWidth="1.2" />
                        <path
                          d="M51 14L56.5 18.5L56.5 23.8L51 28L45.5 23.8L45.5 18.5Z"
                          fill="#f8fafc"
                          stroke="#cbd5e1"
                          strokeWidth="0.8"
                        />
                        <path
                          d="M45.5 18.5L51 21L56.5 18.5M51 14V28M45.5 23.8L51 21L56.5 23.8"
                          stroke="#94a3b8"
                          strokeOpacity="0.7"
                          strokeWidth="0.7"
                        />
                        <circle cx="51" cy="21" r="2.2" fill="#ffffff" />
                        {[0, 60, 120, 180, 240, 300].map((deg, i) => {
                          const rad = (deg * Math.PI) / 180;
                          return (
                            <circle
                              key={i}
                              cx={51 + 7.6 * Math.cos(rad)}
                              cy={21 + 7.6 * Math.sin(rad)}
                              r="1.15"
                              fill="#fde68a"
                              stroke="#b47d1e"
                              strokeWidth="0.45"
                            />
                          );
                        })}
                      </g>
                    ) : (
                      <g transform="rotate(14 40 44)">
                        {/* Ring band */}
                        <circle cx="40" cy="51" r="18" stroke="url(#goldBandGrad)" strokeWidth="4.4" />
                        <circle cx="40" cy="51" r="15.8" stroke="#fff7d6" strokeOpacity="0.45" strokeWidth="0.9" />
                        {/* Diamond setting prongs & crown */}
                        <path
                          d="M27 25L33 15.5H47L53 25L40 35.5L27 25Z"
                          fill="#fef3c7"
                          fillOpacity="0.18"
                          stroke="url(#goldBandGrad)"
                          strokeWidth="2.1"
                          strokeLinejoin="round"
                        />
                        <path d="M27 25H53" stroke="#fde68a" strokeWidth="1.6" />
                        <path
                          d="M33 15.5L36.5 25L40 35.5L43.5 25L47 15.5"
                          stroke="#fef08a"
                          strokeWidth="1.25"
                          strokeLinejoin="round"
                        />
                        <path d="M36.5 25L40 15.5L43.5 25" stroke="#ffffff" strokeOpacity="0.85" strokeWidth="1.1" />
                      </g>
                    )}
                  </svg>
                );
              })()}

              {/* Layer 2 (Middle): Sculpted deep-navy card with dipped S-curve gold & sapphire-blue border */}
              <svg
                viewBox="0 0 600 320"
                preserveAspectRatio="none"
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-[1] w-full h-full drop-shadow-[0_0_16px_rgba(235,187,82,0.22)]"
              >
                <defs>
                  <linearGradient id="sec7CardFill" x1="0" y1="0" x2="600" y2="320" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#051126" />
                    <stop offset="55%" stopColor="#091D3D" />
                    <stop offset="100%" stopColor="#0D2A59" />
                  </linearGradient>
                  <linearGradient id="sec7BorderGrad" x1="0" y1="0" x2="600" y2="320" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#ffe59e" />
                    <stop offset="32%" stopColor="#e6b756" />
                    <stop offset="62%" stopColor="#3b82f6" />
                    <stop offset="82%" stopColor="#ffe394" />
                    <stop offset="100%" stopColor="#f3be52" />
                  </linearGradient>
                </defs>
                {/* Sculpted card shape matching top-right S-curve cutout */}
                <path
                  d="M 4 24 Q 4 4 24 4 L 382 4 C 446 4 468 46 516 50 C 556 54 596 60 596 86 L 596 296 Q 596 316 576 316 L 24 316 Q 4 316 4 296 Z"
                  fill="url(#sec7CardFill)"
                  stroke="url(#sec7BorderGrad)"
                  strokeWidth="2.2"
                  vectorEffect="non-scaling-stroke"
                />
                {/* Soft decorative silk wave along lower rim */}
                <path
                  d="M 6 268 C 120 306 230 278 360 300 C 470 318 545 292 594 268"
                  fill="none"
                  stroke="#f5cf72"
                  strokeOpacity="0.16"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>

              {/* Header */}
              <div className="relative z-10 flex items-start gap-2.5 pr-16">
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#f5cf72]/45 bg-[#0B2246]/85 text-[#f5cf72]">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-4 h-4">
                    <rect x="3" y="4" width="18" height="16" rx="2.5" />
                    <circle cx="9" cy="10" r="1.5" fill="currentColor" />
                    <path d="M4 17l5.2-5 3.8 3.6 2.6-2.4L20 17" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>
                <div className="flex items-center">
                  <label className="block text-sm font-semibold tracking-wide text-white">
                    7. Upload Images (Front / Side / Back)
                  </label>
                </div>
              </div>

              {/* Centered Remove BG / Don't Remove BG Toggle Pills */}
              <div className="relative z-10 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setFormRemoveBg(true)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold transition border ${
                    formRemoveBg
                      ? 'bg-gradient-to-b from-[#fae19c] via-[#e7b94f] to-[#c7932c] text-[#111528] border-[#ffe8a3] shadow-[0_0_16px_rgba(235,187,82,0.45)]'
                      : 'bg-[#0B2246]/90 text-slate-200 border-[#2B528F]/75 hover:border-[#f0c766]/65'
                  }`}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="w-3.5 h-3.5">
                    <path d="M15 4l5 5L8 21H3v-5L15 4z" strokeLinejoin="round" />
                    <path d="M12 7l5 5" />
                  </svg>
                  <span>Remove BG</span>
                  <svg viewBox="0 0 24 24" fill="currentColor" className="w-3.5 h-3.5 opacity-90">
                    <path d="M12 2l1.6 4.4L18 8l-4.4 1.6L12 14l-1.6-4.4L6 8l4.4-1.6L12 2z" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => setFormRemoveBg(false)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition border ${
                    !formRemoveBg
                      ? 'bg-gradient-to-b from-[#fae19c] via-[#e7b94f] to-[#c7932c] text-[#111528] border-[#ffe8a3] shadow-[0_0_16px_rgba(235,187,82,0.45)] font-bold'
                      : 'bg-[#0C254D]/90 text-slate-100 border-[#2B528F]/75 hover:border-[#f0c766]/65'
                  }`}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-3.5 h-3.5 text-[#60A5FA]">
                    <rect x="3" y="4" width="18" height="16" rx="2.5" />
                    <circle cx="9" cy="10" r="1.5" fill="currentColor" />
                    <path d="M4 17l5-4.5 3.5 3.2 2.5-2.2L20 17" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span>Don&apos;t Remove BG</span>
                </button>
              </div>

              {/* Hidden file input (kept accessible to Choose Files button & automated tests) */}
              <input
                ref={formUploadInputRef}
                type="file"
                multiple
                accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                aria-label="Upload product images"
                onChange={(e) => {
                  handleQueueFiles(e.target.files, 'form');
                  e.target.value = '';
                }}
                className="sr-only"
              />

              {/* Split Body: Left Drag & Drop Zone | Right 3-Slot Preview */}
              <div className="relative z-10 grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-stretch pt-0.5">
                {/* Left Column: Drag & Drop + Choose Files */}
                <div
                  onDragEnter={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDragOverForm(true);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!isDragOverForm) setIsDragOverForm(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!e.currentTarget.contains(e.relatedTarget)) {
                      setIsDragOverForm(false);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDragOverForm(false);
                    if (e.dataTransfer?.files?.length) {
                      handleQueueFiles(e.dataTransfer.files, 'form');
                    }
                  }}
                  className={`sm:col-span-5 rounded-xl border-2 border-dashed p-3 flex flex-col items-center justify-center text-center transition ${
                    isDragOverForm
                      ? 'border-[#fae19c] bg-[#103063]/90 shadow-[0_0_18px_rgba(245,207,114,0.3)]'
                      : 'border-[#d8b467]/75 bg-[#081A36]/85 hover:border-[#f0c766]'
                  }`}
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    aria-hidden="true"
                    className="w-10 h-10 text-[#f5cf72] drop-shadow-[0_0_8px_rgba(245,207,114,0.45)]"
                  >
                    <path
                      d="M7 18a4.5 4.5 0 01-.5-8.97A5.5 5.5 0 0117.3 7.4 4.2 4.2 0 0117.5 18H7z"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path d="M12 16V10.5M9.5 12.8L12 10.2l2.5 2.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <p className="mt-1.5 text-xs sm:text-[13px] font-semibold text-white">
                    Drag &amp; Drop Images Here
                  </p>
                  <span className="my-1 text-[11px] text-slate-400">or</span>
                  <button
                    type="button"
                    onClick={() => formUploadInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-b from-[#fae19c] via-[#e7b94f] to-[#c7932c] px-4 py-1.5 text-xs font-bold text-[#111528] shadow-[0_0_14px_rgba(235,187,82,0.4)] hover:brightness-105 transition border border-[#ffe8a3]"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3.5 h-3.5">
                      <path
                        d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <span>Choose Files</span>
                  </button>
                </div>

                {/* Right Column: Front / Side / Back Preview Slots */}
                <div className="sm:col-span-7 sm:border-l sm:border-white/10 sm:pl-3 flex flex-col justify-center">
                  <div className="grid grid-cols-3 gap-2 my-auto">
                    {['Front', 'Side', 'Back'].map((slotName, idx) => {
                      const preview = formFilePreviews[idx];
                      const isPrimary = Boolean(preview) && idx === formPrimaryIndex;
                      return (
                        <div key={slotName} className="flex flex-col items-center gap-1.5">
                          <div
                            onClick={() => {
                              if (!preview) formUploadInputRef.current?.click();
                              else setFormPrimaryIndex(idx);
                            }}
                            title={
                              preview
                                ? `${preview.name} (${preview.sizeKb} KB) — click to set Primary`
                                : `Click to upload ${slotName} view`
                            }
                            className={`relative w-full aspect-square rounded-xl border flex items-center justify-center overflow-hidden p-1 transition cursor-pointer ${
                              isPrimary
                                ? 'border-[#f5cf72] bg-[#102E5C] shadow-[0_0_12px_rgba(245,207,114,0.35)]'
                                : preview
                                ? 'border-[#3B82F6]/70 bg-[#0B234A] hover:border-[#f5cf72]'
                                : 'border-[#1E3B6E] bg-[#071833]/85 hover:border-[#f0c766]/65'
                            }`}
                          >
                            {preview ? (
                              <>
                                <img
                                  src={preview.url}
                                  alt={preview.name}
                                  className="w-full h-full object-contain"
                                />
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setFormFiles((prev) => prev.filter((_, i) => i !== idx));
                                    setFormPrimaryIndex((prevIdx) =>
                                      prevIdx === idx ? 0 : prevIdx > idx ? prevIdx - 1 : prevIdx
                                    );
                                  }}
                                  aria-label={`Remove ${preview.name}`}
                                  className="absolute top-1 right-1 h-4 w-4 rounded-full bg-[#091933]/90 text-rose-300 text-[10px] leading-none flex items-center justify-center border border-white/15 hover:bg-rose-600 hover:text-white"
                                >
                                  ×
                                </button>
                                {isPrimary && (
                                  <span className="absolute top-1 left-1 rounded px-1 py-0.5 text-[7.5px] font-bold bg-gold-400 text-[#091933] leading-none">
                                    ★
                                  </span>
                                )}
                              </>
                            ) : (
                              <PreviewSlotSvg
                                categoryName={selectedFormCategoryName}
                                slotName={slotName}
                              />
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              if (preview) setFormPrimaryIndex(idx);
                              else formUploadInputRef.current?.click();
                            }}
                            className={`inline-flex items-center justify-center rounded-full px-2.5 py-0.5 text-[10px] font-medium border transition ${
                              isPrimary
                                ? 'bg-gold-400 text-[#091933] border-[#ffe8a3] font-bold'
                                : preview
                                ? 'bg-[#102C59] text-[#fae19c] border-[#f0c766]/50 hover:border-[#fae19c]'
                                : 'bg-[#0B2246]/90 text-slate-200 border-[#1E3B6E] hover:border-[#f0c766]/60'
                            }`}
                          >
                            {isPrimary ? `${slotName} ★` : slotName}
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {formFilePreviews.length > 3 && (
                    <div className="grid grid-cols-3 gap-2 pt-2">
                      {formFilePreviews.slice(3).map((preview, extraIdx) => {
                        const idx = extraIdx + 3;
                        const isPrimary = idx === formPrimaryIndex;
                        return (
                          <div
                            key={`${preview.name}-${idx}`}
                            className={`rounded-lg p-1 border text-center ${
                              isPrimary
                                ? 'border-gold-300 bg-[#102A52]'
                                : 'border-white/10 bg-white/[0.03]'
                            }`}
                          >
                            <img
                              src={preview.url}
                              alt={preview.name}
                              className="w-full h-11 object-contain rounded bg-[#091933]"
                            />
                            <p className="text-[9px] text-gold-300 mt-0.5 truncate">{preview.viewLabel}</p>
                            <div className="flex items-center justify-between gap-1 mt-0.5">
                              <button
                                type="button"
                                onClick={() => setFormPrimaryIndex(idx)}
                                className={`text-[8.5px] px-1 rounded ${
                                  isPrimary ? 'bg-gold-400 text-[#091933] font-bold' : 'text-gold-200 underline'
                                }`}
                              >
                                {isPrimary ? 'Primary' : 'Make Primary'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setFormFiles((prev) => prev.filter((_, i) => i !== idx));
                                  setFormPrimaryIndex((prevIdx) =>
                                    prevIdx === idx ? 0 : prevIdx > idx ? prevIdx - 1 : prevIdx
                                  );
                                }}
                                className="text-[10px] text-rose-300"
                                aria-label={`Remove ${preview.name}`}
                              >
                                ×
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {editingProductId && (
                <div className="relative z-10 space-y-2 border-t border-white/10 pt-2.5">
                  <p className="text-[11px] font-semibold text-gold-300">
                    Existing Product Images ({productImages.length})
                  </p>
                  {productImages.length === 0 ? (
                    <p className="text-[11px] text-slate-400">
                      No uploaded images yet. Select file(s) above and click Update Product.
                    </p>
                  ) : (
                    <div className="grid grid-cols-3 gap-2">
                      {productImages.map((img, idx) => {
                        const isBroken = Boolean(brokenImageIds[img.imageId]);
                        return (
                          <div
                            key={img.imageId}
                            className={`rounded-xl p-1.5 border ${
                              img.isPrimary
                                ? 'border-gold-300 bg-[#102A52]'
                                : 'border-white/15 bg-white/[0.03]'
                            }`}
                          >
                            <div className="h-20 rounded-lg bg-[#091933] flex items-center justify-center overflow-hidden p-1">
                              {isBroken ? (
                                <span className="text-[10px] text-amber-200 text-center">
                                  Image missing
                                </span>
                              ) : (
                                <img
                                  src={resolveImageUrl(img.imagePath, img.imageId)}
                                  alt={productForm.productName || 'Product'}
                                  onError={() =>
                                    setBrokenImageIds((prev) => ({
                                      ...prev,
                                      [img.imageId]: true,
                                    }))
                                  }
                                  style={{
                                    filter: 'brightness(1.14) contrast(1.10) saturate(1.12)',
                                  }}
                                  className="w-full h-full object-contain"
                                />
                              )}
                            </div>
                            <p className="text-[9.5px] text-gold-300 font-semibold mt-1 truncate">
                              {getViewLabel(idx)}
                            </p>
                            <div className="flex items-center justify-between gap-1 mt-1">
                              {img.isPrimary ? (
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-gold-400 text-[#091933] font-bold">
                                  Primary
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleSetPrimaryImage(img.imageId)}
                                  className="text-[9.5px] text-gold-200 underline disabled:opacity-50"
                                >
                                  Make Primary
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleDeleteImage(img.imageId)}
                                className="text-[9.5px] text-rose-300 hover:underline disabled:opacity-50"
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {formNotice && (
              <div
                role="status"
                aria-live="polite"
                className={`rounded-xl px-3.5 py-2.5 text-xs font-medium flex items-start justify-between gap-2 border ${
                  formNotice.type === 'success'
                    ? 'bg-emerald-950/70 border-emerald-400/40 text-emerald-200'
                    : 'bg-rose-950/70 border-rose-400/50 text-rose-200'
                }`}
              >
                <span>{formNotice.text}</span>
                <button
                  type="button"
                  onClick={() => setFormNotice(null)}
                  className="text-[11px] font-semibold underline shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={busy}
                className="gold-shimmer-btn rounded-full px-5 py-2 text-xs font-semibold disabled:opacity-60 disabled:cursor-wait"
              >
                <span className="relative z-10">
                  {busy
                    ? formFiles.length > 0
                      ? 'Uploading & Saving...'
                      : 'Saving...'
                    : editingProductId
                    ? 'Update Product'
                    : 'Create Product'}
                </span>
              </button>
              {editingProductId && (
                <button
                  type="button"
                  onClick={() => {
                    setFormNotice(null);
                    resetProductForm();
                  }}
                  className="rounded-full px-4 py-2 text-xs bg-white/10 hover:bg-white/20"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          {/* Products List + Pagination + Image Manager */}
          <div className="lg:col-span-7 space-y-5">
            <div className="rounded-2xl bg-white p-5 border border-[#E2D6BE] shadow-sm space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="search"
                  value={productFilters.search}
                  onChange={(e) =>
                    setProductFilters((prev) => ({
                      ...prev,
                      search: e.target.value,
                      pageNumber: 1,
                    }))
                  }
                  placeholder="Filter by product name or item code..."
                  className="flex-1 min-w-[200px] rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <select
                  aria-label="Filter by Gender"
                  value={productFilters.genderId}
                  onChange={(e) =>
                    setProductFilters((prev) => ({
                      ...prev,
                      genderId: e.target.value,
                      categoryId: '',
                      pageNumber: 1,
                    }))
                  }
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">All Genders</option>
                  {activeGenders.map((g) => (
                    <option key={g.genderId} value={g.genderId}>
                      {g.genderName}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter by Category"
                  value={productFilters.categoryId}
                  onChange={(e) =>
                    setProductFilters((prev) => ({
                      ...prev,
                      categoryId: e.target.value,
                      pageNumber: 1,
                    }))
                  }
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">All Categories</option>
                  {filterCategories.map((c) => (
                    <option key={c.categoryId} value={c.categoryId}>
                      {c.categoryName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="divide-y divide-slate-200">
                {products.length === 0 ? (
                  <p className="py-6 text-center text-sm text-slate-500">
                    No products returned for the selected filters.
                  </p>
                ) : (
                  products.map((p) => {
                    const visualPiece = normalizeBackendProduct(p, genderCategories);
                    const isExpanded = imageManagerProduct?.productId === p.productId;
                    return (
                    <div
                      key={p.productId}
                      className={`py-3.5 transition ${isExpanded ? 'bg-ivory-100/70 -mx-2 px-2 rounded-xl' : ''}`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div
                          role="button"
                          tabIndex={0}
                          aria-expanded={isExpanded}
                          aria-label={`Open full image list for ${p.productName}`}
                          onClick={() =>
                            isExpanded
                              ? setImageManagerProduct(null)
                              : openImageManager(p)
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              if (isExpanded) {
                                setImageManagerProduct(null);
                              } else {
                                openImageManager(p);
                              }
                            }
                          }}
                          className="cursor-pointer flex items-center gap-3.5 min-w-0 flex-1"
                        >
                          <div className="w-20 h-20 sm:w-24 sm:h-24 p-1.5 rounded-xl bg-[#091933] border border-[#E2D6BE] flex items-center justify-center shrink-0 overflow-hidden shadow-sm">
                            <JewelleryVisual
                              piece={visualPiece}
                              enhanceClarity
                              tightCrop
                              className="w-full h-full"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-mono px-2 py-0.5 rounded bg-ivory-200 text-[#091933]">
                                {p.itemCode}
                              </span>
                              <p className="font-semibold text-sm text-[#091933]">
                                {p.productName}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 mt-1">
                              <p className="text-xs text-slate-600">
                                {p.gender} · {p.category}
                                {p.subCategoryName ? ` · ${p.subCategoryName}` : ''} · {p.metalType}
                              </p>
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                  isExpanded
                                    ? 'bg-[#091933] text-gold-300'
                                    : 'bg-ivory-200 text-[#091933]'
                                }`}
                              >
                                View Image {isExpanded ? '▴' : '▾'}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div
                          className="flex flex-wrap items-center gap-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => onTryProduct?.(p)}
                            className="rounded-full px-3 py-1 text-xs font-semibold bg-[#091933] text-gold-300"
                          >
                            Try On
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const matchedGc = activeGenderCategories.find(
                                (gc) => gc.genderCategoryId === p.genderCategoryId
                              );
                              setFormNotice(null);
                              setEditingProductId(p.productId);
                              setProductForm({
                                genderId: matchedGc ? String(matchedGc.genderId) : '',
                                categoryId: matchedGc ? String(matchedGc.categoryId) : '',
                                genderCategoryId: String(p.genderCategoryId),
                                subCategoryId: p.subCategoryId ? String(p.subCategoryId) : '',
                                productName: p.productName,
                                itemCode: p.itemCode,
                                metalType: p.metalType,
                                description: p.description || '',
                              });
                              openImageManager(p);
                              editFormRef.current?.scrollIntoView?.({
                                behavior: 'smooth',
                                block: 'start',
                              });
                            }}
                            className="rounded-full px-3 py-1 text-xs font-medium border border-slate-300"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeactivateProduct(p.productId)}
                            className="rounded-full px-3 py-1 text-xs font-medium text-rose-700 border border-rose-200 hover:bg-rose-50"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                      {isExpanded && renderImageManagerPanel()}
                    </div>
                    );
                  })
                )}
              </div>

              {/* Pagination */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-slate-600">
                <span>
                  Page {pagination.pageNumber} of {Math.max(1, pagination.totalPages)} (
                  {pagination.totalRecords} total)
                </span>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5">
                    <span>Show:</span>
                    <select
                      aria-label="Products per page"
                      value={productFilters.pageSize}
                      onChange={(e) =>
                        setProductFilters((prev) => ({
                          ...prev,
                          pageSize: Number(e.target.value),
                          pageNumber: 1,
                        }))
                      }
                      className="rounded-lg border border-slate-300 px-2 py-1 text-xs bg-white"
                    >
                      <option value={5}>5</option>
                      <option value={8}>8</option>
                      <option value={25}>25</option>
                      <option value={100}>All (100)</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    disabled={pagination.pageNumber <= 1}
                    onClick={() =>
                      setProductFilters((prev) => ({
                        ...prev,
                        pageNumber: Math.max(1, prev.pageNumber - 1),
                      }))
                    }
                    className="rounded-full px-3 py-1 border border-slate-300 disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={pagination.pageNumber >= pagination.totalPages}
                    onClick={() =>
                      setProductFilters((prev) => ({
                        ...prev,
                        pageNumber: prev.pageNumber + 1,
                      }))
                    }
                    className="rounded-full px-3 py-1 border border-slate-300 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>

            {/* Product Images Manager Panel fallback when active product is outside visible list page */}
            {imageManagerProduct &&
              !products.some((p) => p.productId === imageManagerProduct.productId) &&
              renderImageManagerPanel()}
          </div>
        </div>
      )}

      {/* 2. GENDERS */}
      {activeTab === 'genders' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          <form
            onSubmit={handleGenderSubmit}
            className="md:col-span-4 rounded-2xl bg-[#091933] text-white p-5 space-y-3 h-fit"
          >
            <h2 className="text-lg font-bold">
              {editingGenderId ? 'Update Gender' : 'Add Gender'}
            </h2>
            <input
              required
              maxLength={50}
              value={genderName}
              onChange={(e) => setGenderName(e.target.value)}
              placeholder="e.g., Female, Male, Kids"
              className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busy}
                className="gold-shimmer-btn rounded-full px-5 py-2 text-xs font-semibold"
              >
                <span className="relative z-10">
                  {editingGenderId ? 'Update' : 'Create'}
                </span>
              </button>
              {editingGenderId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingGenderId(null);
                    setGenderName('');
                  }}
                  className="rounded-full px-4 py-2 text-xs bg-white/10"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div className="md:col-span-8 space-y-4">
            <div className="rounded-2xl bg-white p-5 border border-[#E2D6BE] divide-y divide-slate-200">
              {genders.map((g) => (
                <div key={g.genderId} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-sm text-[#091933]">{g.genderName}</p>
                    <p className="text-xs text-slate-500">
                      ID #{g.genderId} · {g.isActive ? 'Active' : 'Inactive'}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleViewGenderCategories(g)}
                      className="rounded-full px-3 py-1 text-xs bg-ivory-200 text-[#091933]"
                    >
                      Categories
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingGenderId(g.genderId);
                        setGenderName(g.genderName);
                      }}
                      className="rounded-full px-3 py-1 text-xs border border-slate-300"
                    >
                      Edit
                    </button>
                    {g.isActive && (
                      <button
                        type="button"
                        onClick={async () => {
                          await gendersApi.remove(g.genderId);
                          showSuccess('Gender deactivated.');
                          await refreshAll();
                        }}
                        className="rounded-full px-3 py-1 text-xs text-rose-700 border border-rose-200"
                      >
                        Deactivate
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {genderMappedCategories && (
              <div className="rounded-2xl bg-[#091933] text-white p-4">
                <p className="text-xs text-gold-300 font-semibold mb-2">
                  Active Categories for {genderMappedCategories.genderName}:
                </p>
                <div className="flex flex-wrap gap-2">
                  {genderMappedCategories.items.length === 0 ? (
                    <span className="text-xs text-slate-300">No active mapped categories.</span>
                  ) : (
                    genderMappedCategories.items.map((item) => (
                      <span
                        key={item.genderCategoryId}
                        className="rounded-full px-3 py-1 text-xs bg-white/10 border border-white/15"
                      >
                        {item.categoryName}
                      </span>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. CATEGORIES */}
      {activeTab === 'categories' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          <form
            onSubmit={handleCategorySubmit}
            className="md:col-span-4 rounded-2xl bg-[#091933] text-white p-5 space-y-3 h-fit"
          >
            <h2 className="text-lg font-bold">
              {editingCategoryId ? 'Update Category' : 'Add Category'}
            </h2>
            <input
              required
              maxLength={100}
              value={categoryForm.categoryName}
              onChange={(e) =>
                setCategoryForm((prev) => ({ ...prev, categoryName: e.target.value }))
              }
              placeholder="Category name (e.g., Haram)"
              className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
            />
            <input
              maxLength={250}
              value={categoryForm.description}
              onChange={(e) =>
                setCategoryForm((prev) => ({ ...prev, description: e.target.value }))
              }
              placeholder="Description (optional)"
              className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busy}
                className="gold-shimmer-btn rounded-full px-5 py-2 text-xs font-semibold"
              >
                <span className="relative z-10">
                  {editingCategoryId ? 'Update' : 'Create'}
                </span>
              </button>
              {editingCategoryId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingCategoryId(null);
                    setCategoryForm({ categoryName: '', description: '' });
                  }}
                  className="rounded-full px-4 py-2 text-xs bg-white/10"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div className="md:col-span-8 rounded-2xl bg-white p-5 border border-[#E2D6BE] divide-y divide-slate-200">
            {categories.map((c) => (
              <div key={c.categoryId} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-sm text-[#091933]">{c.categoryName}</p>
                  <p className="text-xs text-slate-500">
                    {c.description || 'No description'}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCategoryId(c.categoryId);
                      setCategoryForm({
                        categoryName: c.categoryName,
                        description: c.description || '',
                      });
                    }}
                    className="rounded-full px-3 py-1 text-xs border border-slate-300"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await categoriesApi.remove(c.categoryId);
                      showSuccess('Category deactivated.');
                      await refreshAll();
                    }}
                    className="rounded-full px-3 py-1 text-xs text-rose-700 border border-rose-200"
                  >
                    Deactivate
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. GENDER-CATEGORIES MAPPINGS */}
      {activeTab === 'mappings' && (() => {
        const selectedMappingGender = activeGenders.find(
          (g) => String(g.genderId) === String(mappingForm.genderId)
        );
        const mappingCategoryOptions = selectedMappingGender
          ? activeCategories.filter((c) =>
              isCategoryAllowedForAudience(selectedMappingGender.genderName, c.categoryName)
            )
          : activeCategories;

        return (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          <form
            onSubmit={handleMappingSubmit}
            className="md:col-span-4 rounded-2xl bg-[#091933] text-white p-5 space-y-3 h-fit"
          >
            <h2 className="text-lg font-bold">Map Gender &amp; Category</h2>
            <select
              required
              aria-label="Mapping Gender"
              value={mappingForm.genderId}
              onChange={(e) =>
                setMappingForm({ genderId: e.target.value, categoryId: '' })
              }
              className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
            >
              <option value="">Select Active Gender</option>
              {activeGenders.map((g) => (
                <option key={g.genderId} value={g.genderId}>
                  {g.genderName}
                </option>
              ))}
            </select>
            <select
              required
              aria-label="Mapping Category"
              value={mappingForm.categoryId}
              onChange={(e) =>
                setMappingForm((prev) => ({ ...prev, categoryId: e.target.value }))
              }
              className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
            >
              <option value="">Select Active Category</option>
              {mappingCategoryOptions.map((c) => (
                <option key={c.categoryId} value={c.categoryId}>
                  {c.categoryName}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={busy}
              className="gold-shimmer-btn rounded-full px-5 py-2 text-xs font-semibold"
            >
              <span className="relative z-10">Create Mapping</span>
            </button>
          </form>

          <div className="md:col-span-8 rounded-2xl bg-white p-5 border border-[#E2D6BE] divide-y divide-slate-200">
            {activeGenderCategories.length === 0 ? (
              <p className="py-4 text-sm text-slate-500">No active gender-category mappings.</p>
            ) : (
              activeGenderCategories.map((gc) => (
                <div
                  key={gc.genderCategoryId}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <div>
                    <p className="font-semibold text-sm text-[#091933]">
                      {gc.genderName} → {gc.categoryName}
                    </p>
                    <p className="text-xs text-slate-500">
                      Mapping #{gc.genderCategoryId} · {gc.isActive ? 'Active' : 'Inactive'}
                    </p>
                  </div>
                  {gc.isActive && (
                    <button
                      type="button"
                      onClick={async () => {
                        await genderCategoriesApi.remove(gc.genderCategoryId);
                        showSuccess('Mapping deactivated.');
                        await refreshAll();
                      }}
                      className="rounded-full px-3 py-1 text-xs text-rose-700 border border-rose-200"
                    >
                      Deactivate
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
        );
      })()}

      {/* 4B. SUBCATEGORIES */}
      {activeTab === 'subcategories' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          <form
            onSubmit={handleSubCategorySubmit}
            className="md:col-span-4 rounded-2xl bg-[#091933] text-white p-5 space-y-3 h-fit"
          >
            <h2 className="text-lg font-bold">
              {editingSubCategoryId ? 'Update Subcategory' : 'Add Subcategory'}
            </h2>
            <select
              required
              aria-label="Subcategory Parent Mapping"
              value={subCategoryForm.genderCategoryId}
              onChange={(e) =>
                setSubCategoryForm((prev) => ({
                  ...prev,
                  genderCategoryId: e.target.value,
                }))
              }
              className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
            >
              <option value="">Select Gender &amp; Category</option>
              {activeGenderCategories.map((gc) => (
                <option key={gc.genderCategoryId} value={gc.genderCategoryId}>
                  {gc.genderName} → {gc.categoryName}
                </option>
              ))}
            </select>
            <input
              required
              maxLength={100}
              aria-label="Subcategory Name"
              value={subCategoryForm.subCategoryName}
              onChange={(e) =>
                setSubCategoryForm((prev) => ({
                  ...prev,
                  subCategoryName: e.target.value,
                }))
              }
              placeholder="e.g., Helix, Upper Lobe, Lobe"
              className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
            />
            <input
              maxLength={250}
              aria-label="Subcategory Description"
              value={subCategoryForm.description}
              onChange={(e) =>
                setSubCategoryForm((prev) => ({
                  ...prev,
                  description: e.target.value,
                }))
              }
              placeholder="Optional description"
              className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busy}
                className="gold-shimmer-btn rounded-full px-5 py-2 text-xs font-semibold"
              >
                <span className="relative z-10">
                  {editingSubCategoryId ? 'Update Subcategory' : 'Create Subcategory'}
                </span>
              </button>
              {editingSubCategoryId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingSubCategoryId(null);
                    setSubCategoryForm({
                      genderCategoryId: '',
                      subCategoryName: '',
                      description: '',
                    });
                  }}
                  className="rounded-full px-4 py-2 text-xs bg-white/10"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div className="md:col-span-8 rounded-2xl bg-white p-5 border border-[#E2D6BE] divide-y divide-slate-200">
            {activeSubCategories.length === 0 ? (
              <p className="py-4 text-sm text-slate-500">No active subcategories created yet.</p>
            ) : (
              activeSubCategories.map((sc) => {
                const matchedGc = activeGenderCategories.find(
                  (gc) => gc.genderCategoryId === sc.genderCategoryId
                );
                const parentLabel = matchedGc
                  ? `${matchedGc.genderName} → ${matchedGc.categoryName}`
                  : sc.genderName && sc.categoryName
                    ? `${sc.genderName} → ${sc.categoryName}`
                    : `Mapping #${sc.genderCategoryId}`;
                return (
                  <div
                    key={sc.subCategoryId}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="font-semibold text-sm text-[#091933]">
                        {sc.subCategoryName}{' '}
                        <span className="text-xs font-normal text-slate-500">
                          ({parentLabel})
                        </span>
                      </p>
                      <p className="text-xs text-slate-500">
                        Subcategory #{sc.subCategoryId}
                        {sc.description ? ` · ${sc.description}` : ''}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSubCategoryId(sc.subCategoryId);
                          setSubCategoryForm({
                            genderCategoryId: String(sc.genderCategoryId),
                            subCategoryName: sc.subCategoryName,
                            description: sc.description || '',
                          });
                        }}
                        className="rounded-full px-3 py-1 text-xs border border-slate-300"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await subCategoriesApi.remove(sc.subCategoryId);
                          showSuccess('Subcategory deactivated.');
                          await refreshAll();
                        }}
                        className="rounded-full px-3 py-1 text-xs text-rose-700 border border-rose-200"
                      >
                        Deactivate
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* 5. METAL TYPES */}
      {activeTab === 'metals' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          <form
            onSubmit={handleMetalSubmit}
            className="md:col-span-4 rounded-2xl bg-[#091933] text-white p-5 space-y-3 h-fit"
          >
            <h2 className="text-lg font-bold">
              {editingMetalId ? 'Update Metal Type' : 'Add Metal Type'}
            </h2>
            <input
              required
              maxLength={100}
              value={metalName}
              onChange={(e) => setMetalName(e.target.value)}
              placeholder="e.g., Platinum, Gold, Silver"
              className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busy}
                className="gold-shimmer-btn rounded-full px-5 py-2 text-xs font-semibold"
              >
                <span className="relative z-10">
                  {editingMetalId ? 'Update' : 'Create'}
                </span>
              </button>
              {editingMetalId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingMetalId(null);
                    setMetalName('');
                  }}
                  className="rounded-full px-4 py-2 text-xs bg-white/10"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div className="md:col-span-8 rounded-2xl bg-white p-5 border border-[#E2D6BE] divide-y divide-slate-200">
            {metalTypes.map((m) => (
              <div key={m.metalTypeId} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-sm text-[#091933]">{m.metalName}</p>
                  <p className="text-xs text-slate-500">ID #{m.metalTypeId}</p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMetalId(m.metalTypeId);
                      setMetalName(m.metalName);
                    }}
                    className="rounded-full px-3 py-1 text-xs border border-slate-300"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await metalTypesApi.remove(m.metalTypeId);
                      showSuccess('Metal type deactivated.');
                      await refreshAll();
                    }}
                    className="rounded-full px-3 py-1 text-xs text-rose-700 border border-rose-200"
                  >
                    Deactivate
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
