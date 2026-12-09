import {
  Check,
  CloudOff,
  Copy,
  Database,
  HardDrive,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { ConfirmModal } from '../components/StudioModals';
import { useStudio } from '../context/StudioContext';
import { formatBytes } from '../lib/imageUtils';
import { getStorageEstimate } from '../lib/storageDb';
import { ProjectStatus } from '../types/book';

const ENV_TEMPLATE = `VITE_FIREBASE_API_KEY="your-api-key"
VITE_FIREBASE_AUTH_DOMAIN="your-project.firebaseapp.com"
VITE_FIREBASE_PROJECT_ID="your-project-id"
VITE_FIREBASE_STORAGE_BUCKET="your-project.firebasestorage.app"
VITE_FIREBASE_MESSAGING_SENDER_ID="your-sender-id"
VITE_FIREBASE_APP_ID="your-app-id"`;

const FIRESTORE_RULES_TEMPLATE = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if false;
    }

    match /users/{userId}/projects/{projectId} {
      allow read, write: if request.auth != null
        && request.auth.uid == userId
        && request.auth.token.email_verified == true;

      match /pages/{pageId} {
        allow read, write: if request.auth != null
          && request.auth.uid == userId
          && request.auth.token.email_verified == true;
      }

      match /assets/{assetId} {
        allow read, write: if request.auth != null
          && request.auth.uid == userId
          && request.auth.token.email_verified == true;
      }

      match /unassigned/{uploadId} {
        allow read, write: if request.auth != null
          && request.auth.uid == userId
          && request.auth.token.email_verified == true;
      }
    }
  }
}`;

const STORAGE_RULES_TEMPLATE = `rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    match /users/{userId}/projects/{projectId}/{allPaths=**} {
      allow read, delete: if request.auth != null && request.auth.uid == userId;
      allow write: if request.auth != null
        && request.auth.uid == userId
        && request.resource.size < 50 * 1024 * 1024
        && request.resource.contentType.matches('image/(png|jpeg|webp)');
    }
  }
}`;

export function SettingsView() {
  const { state, updateProject, updatePage, resetAllToDefaults } = useStudio();
  const [storageInfo, setStorageInfo] = useState<{ usage: number; quota: number } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'project' | 'pages' | 'firebase'>('project');

  useEffect(() => {
    getStorageEstimate().then(setStorageInfo);
  }, [state]);

  const sortedPages = useMemo(() => {
    if (!state) return [];
    return [...state.pages].sort((a, b) => a.pageNumber - b.pageNumber);
  }, [state]);

  if (!state) return null;

  const copySnippet = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Section Tabs */}
      <section className="bg-white border border-[#E6E0D4] rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="font-editorial text-2xl font-semibold text-[#1B3B2B]">
              Studio Settings
            </h1>
            <p className="text-xs text-[#616763] mt-1">
              Manage book metadata, edit all 28 page themes, inspect storage usage, or review Firebase Cloud setup.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#EFEAE0] rounded-lg self-start">
            {(
              [
                { id: 'project', label: 'Project Details' },
                { id: 'pages', label: 'Page Themes (28)' },
                { id: 'firebase', label: 'Storage & Firebase Setup' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'bg-white text-[#1B3B2B] shadow-xs'
                    : 'text-[#616763] hover:text-[#1F2421]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {activeTab === 'project' && (
        <section className="bg-white border border-[#E6E0D4] rounded-xl p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 max-w-3xl">
            <div>
              <label className="block text-xs font-medium text-[#4F5551] mb-1.5">
                Book Title
              </label>
              <input
                type="text"
                value={state.project.title}
                onChange={(e) => updateProject({ title: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#4F5551] mb-1.5">
                Production Status
              </label>
              <select
                value={state.project.status}
                onChange={(e) => updateProject({ status: e.target.value as ProjectStatus })}
                className="w-full px-3 py-2 text-sm bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
              >
                <option value="planning">Planning</option>
                <option value="in_production">In Production</option>
                <option value="review">Editorial Review</option>
                <option value="ready_for_layout">Ready for Layout</option>
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-[#4F5551] mb-1.5">
                Project Subtitle / Description
              </label>
              <input
                type="text"
                value={state.project.subtitle}
                onChange={(e) => updateProject({ subtitle: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
              />
            </div>
          </div>

          <div className="pt-5 border-t border-[#ECE6DA] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[#1F2421]">Reset Studio to Default 28 Pages</p>
              <p className="text-xs text-[#616763] mt-0.5">
                Restores the original 28-page Fantasy First Words catalog and clears all locally stored artwork files.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setConfirmResetOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#9B2C2C] bg-[#FDF2F2] border border-[#F3C6C6] hover:bg-[#FBE4E4] rounded-lg whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Workspace
            </button>
          </div>
        </section>
      )}

      {activeTab === 'pages' && (
        <section className="bg-white border border-[#E6E0D4] rounded-xl p-6 space-y-4">
          <div>
            <h2 className="font-editorial text-lg font-semibold text-[#1F2421]">
              Edit Page Titles, Themes &amp; Descriptions
            </h2>
            <p className="text-xs text-[#616763] mt-0.5">
              Changes autosave immediately and update export folder names.
            </p>
          </div>

          <div className="divide-y divide-[#EFEAE0]">
            {sortedPages.map((page) => (
              <div
                key={page.id}
                className="py-3.5 grid grid-cols-1 lg:grid-cols-12 gap-3 items-start"
              >
                <div className="lg:col-span-1 pt-2 font-mono text-xs font-semibold text-[#A67C2E] tabular-nums">
                  P{String(page.pageNumber).padStart(2, '0')}
                </div>
                <div className="lg:col-span-3">
                  <label className="sr-only">Page Title</label>
                  <input
                    type="text"
                    value={page.title}
                    onChange={(e) => updatePage(page.id, { title: e.target.value })}
                    placeholder="Page title"
                    className="w-full px-2.5 py-1.5 text-xs font-medium bg-[#FAF8F4] border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
                  />
                </div>
                <div className="lg:col-span-3">
                  <label className="sr-only">Theme</label>
                  <input
                    type="text"
                    value={page.theme}
                    onChange={(e) => updatePage(page.id, { theme: e.target.value })}
                    placeholder="Theme"
                    className="w-full px-2.5 py-1.5 text-xs bg-[#FAF8F4] border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
                  />
                </div>
                <div className="lg:col-span-5">
                  <label className="sr-only">Description</label>
                  <input
                    type="text"
                    value={page.description}
                    onChange={(e) => updatePage(page.id, { description: e.target.value })}
                    placeholder="Spread description"
                    className="w-full px-2.5 py-1.5 text-xs bg-[#FAF8F4] border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#1B3B2B]"
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {activeTab === 'firebase' && (
        <div className="space-y-6">
          {/* Current Storage Status Banner */}
          <section className="bg-white border border-[#E6E0D4] rounded-xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 bg-[#FAF8F4] border border-[#DFD8CA] rounded-lg text-[#9A6B16] shrink-0">
                <CloudOff className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h2 className="font-editorial text-lg font-semibold text-[#1F2421]">
                  Firebase Cloud Sync Is Not Provisioned
                </h2>
                <p className="text-xs text-[#4F5551] leading-relaxed max-w-3xl">
                  Because Firebase setup has not been provisioned for this project yet, cross-device cloud sync is currently inactive. All checklist data and full-resolution original image files are stored locally in this browser using IndexedDB so you can work without losing quality—be sure to export ZIP backups regularly if switching devices.
                </p>
              </div>
            </div>

            {storageInfo && (
              <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-[#ECE6DA] text-xs text-[#4F5551]">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <HardDrive className="w-3.5 h-3.5 text-[#1B3B2B]" />
                  Local Browser Storage Used:
                </span>
                <span className="font-mono tabular-nums font-semibold text-[#1B3B2B]">
                  {formatBytes(storageInfo.usage)}
                </span>
                <span className="text-[#8A8578]">/ {formatBytes(storageInfo.quota)} available</span>
              </div>
            )}
          </section>

          {/* Firebase Configuration Instructions */}
          <section className="bg-white border border-[#E6E0D4] rounded-xl p-6 space-y-5">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-[#A67C2E]" />
              <h2 className="font-editorial text-lg font-semibold text-[#1F2421]">
                Firebase Setup &amp; Security Rules Reference
              </h2>
            </div>

            <ol className="list-decimal list-inside space-y-2 text-xs text-[#3F4541] leading-relaxed">
              <li>Create a Firebase project in the Firebase Console and enable Google Sign-In under Authentication.</li>
              <li>Provision Cloud Firestore (for projects, pages, asset checklists, and metadata) and Firebase Storage (for original PNG/JPG/WEBP artwork files).</li>
              <li>Add your Firebase Web App credentials to your environment configuration using the variables below.</li>
              <li>Deploy the Firestore and Storage security rules below to restrict read/write access strictly to your authenticated account.</li>
            </ol>

            {/* Env vars */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[#1F2421]">
                  Required Firebase Configuration Variables
                </p>
                <button
                  type="button"
                  onClick={() => copySnippet('env', ENV_TEMPLATE)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#1B3B2B] hover:underline"
                >
                  {copiedKey === 'env' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'env' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="p-3.5 bg-[#FAF8F4] border border-[#E6E0D4] rounded-lg text-[11px] font-mono text-[#1F2421] overflow-x-auto">
                {ENV_TEMPLATE}
              </pre>
            </div>

            {/* Firestore Rules */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[#1F2421] inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#1B3B2B]" />
                  Cloud Firestore Security Rules (`firestore.rules`)
                </p>
                <button
                  type="button"
                  onClick={() => copySnippet('firestore', FIRESTORE_RULES_TEMPLATE)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#1B3B2B] hover:underline"
                >
                  {copiedKey === 'firestore' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedKey === 'firestore' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="p-3.5 bg-[#FAF8F4] border border-[#E6E0D4] rounded-lg text-[11px] font-mono text-[#1F2421] overflow-x-auto">
                {FIRESTORE_RULES_TEMPLATE}
              </pre>
            </div>

            {/* Storage Rules */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[#1F2421] inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#1B3B2B]" />
                  Firebase Storage Security Rules (`storage.rules`)
                </p>
                <button
                  type="button"
                  onClick={() => copySnippet('storage', STORAGE_RULES_TEMPLATE)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#1B3B2B] hover:underline"
                >
                  {copiedKey === 'storage' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedKey === 'storage' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="p-3.5 bg-[#FAF8F4] border border-[#E6E0D4] rounded-lg text-[11px] font-mono text-[#1F2421] overflow-x-auto">
                {STORAGE_RULES_TEMPLATE}
              </pre>
            </div>
          </section>
        </div>
      )}

      <ConfirmModal
        open={confirmResetOpen}
        title="Reset Studio Workspace"
        message="This will restore all 28 default pages and illustration checklists, and permanently delete all uploaded images and unassigned files stored in this browser. Export a ZIP first if you want to keep your artwork."
        confirmLabel="Reset Everything"
        destructive
        onCancel={() => setConfirmResetOpen(false)}
        onConfirm={async () => {
          await resetAllToDefaults();
          setConfirmResetOpen(false);
        }}
      />
    </div>
  );
}
