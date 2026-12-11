"use client";

import * as React from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Captions,
  Check,
  ChevronDown,
  Film,
  Layers,
  Play,
  Scissors,
  Sparkles,
  Upload,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

const PLATFORMS = [
  { name: "YouTube Shorts", ratio: "9:16", spec: "1080×1920 • Up to 60s" },
  { name: "TikTok", ratio: "9:16", spec: "1080×1920 • Up to 180s" },
  { name: "Instagram Reels", ratio: "9:16", spec: "1080×1920 • Up to 90s" },
  { name: "LinkedIn Video", ratio: "1:1", spec: "1080×1080 • Executive Feed" },
  { name: "Facebook Reels", ratio: "4:5", spec: "1080×1350 • Social Feed" },
];

const FAQS = [
  {
    q: "How does CLIPFORGE find the best moments in long videos?",
    a: "CLIPFORGE extracts audio with FFmpeg, transcribes speech with timestamps via Whisper or Gemini Audio, and evaluates narrative hooks, clarity, emotional engagement, and standalone context using Gemini AI.",
  },
  {
    q: "Are edits non-destructive?",
    a: "Yes. Trims, splits, color adjustments, audio levels, text overlays, and reframing are saved as an Edit Decision List (EDL) in the database and rendered cleanly via FFmpeg when you export.",
  },
  {
    q: "What formats can I upload and export?",
    a: "Upload MP4, MOV, MKV, WebM, and AVI files. Export real downloadable MP4 or MOV videos in 720p, 1080p, 1440p, or 4K at 24, 30, or 60 FPS using H.264 or H.265.",
  },
  {
    q: "Does it support Hindi, English, and Hinglish captions?",
    a: "Yes. Caption Studio supports English, Hindi, and Hinglish transcription, word-level highlights, 8 creator presets, custom style saving, and SRT/VTT import and export.",
  },
];

export default function LandingPage() {
  const [openFaq, setOpenFaq] = React.useState<number | null>(0);
  const [previewRatio, setPreviewRatio] = React.useState<"9:16" | "16:9">("9:16");

  return (
    <div className="min-h-screen bg-[#09090b] text-[#f5f5f7] selection:bg-blue-500/30">
      {/* Header */}
      <header className="sticky top-0 z-40 glass-panel border-t-0 border-x-0">
        <div className="max-w-7xl mx-auto px-5 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-500 to-blue-700 flex items-center justify-center shadow-[0_0_24px_rgba(59,130,246,0.4)]">
              <Film className="w-4 h-4 text-white" />
            </div>
            <span className="font-semibold tracking-tight text-base">CLIPFORGE</span>
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-xs font-medium text-zinc-400">
            <a href="#how-it-works" className="hover:text-white transition-colors">How it works</a>
            <a href="#features" className="hover:text-white transition-colors">Features</a>
            <a href="#captions" className="hover:text-white transition-colors">Captions</a>
            <a href="#pricing" className="hover:text-white transition-colors">Pricing</a>
            <a href="#faq" className="hover:text-white transition-colors">FAQ</a>
          </nav>

          <div className="flex items-center gap-2.5">
            <Link href="/auth">
              <Button variant="ghost" size="sm">Sign in</Button>
            </Link>
            <Link href="/dashboard">
              <Button size="sm">
                Start Creating <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden pt-20 pb-24 px-5">
        <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(ellipse_at_top,rgba(59,130,246,0.16),transparent_55%)]" />
        <div className="max-w-6xl mx-auto text-center relative z-10">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/5 border border-white/10 text-xs text-zinc-300 mb-6"
          >
            <Sparkles className="w-3.5 h-3.5 text-blue-400" />
            One Long Video. Endless Viral Moments.
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.05 }}
            className="text-4xl sm:text-6xl font-semibold tracking-tight leading-[1.08] max-w-4xl mx-auto"
          >
            Turn Long Videos Into{" "}
            <span className="bg-gradient-to-r from-blue-400 to-blue-200 bg-clip-text text-transparent">
              Short-Form Gold.
            </span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="text-base sm:text-lg text-zinc-400 max-w-2xl mx-auto mt-5 leading-relaxed"
          >
            Find your best moments, create engaging clips, generate captions, and publish everywhere — powered by AI.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.15 }}
            className="flex flex-wrap items-center justify-center gap-3 mt-8"
          >
            <Link href="/dashboard">
              <Button size="lg" className="px-6">
                <Upload className="w-4 h-4" /> Start Creating
              </Button>
            </Link>
            <a href="#features">
              <Button size="lg" variant="outline" className="px-6">
                Explore Features
              </Button>
            </a>
          </motion.div>

          {/* Authentic Studio UI Preview */}
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.22 }}
            className="mt-14 rounded-3xl border border-white/10 bg-[#111217] shadow-[0_30px_100px_rgba(0,0,0,0.75)] overflow-hidden text-left"
          >
            <div className="h-11 px-4 border-b border-white/8 flex items-center justify-between bg-[#15171e]">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-zinc-700" />
                <span className="w-2.5 h-2.5 rounded-full bg-zinc-700" />
                <span className="w-2.5 h-2.5 rounded-full bg-zinc-700" />
                <span className="ml-2 text-xs text-zinc-400 font-mono">
                  CLIPFORGE Studio — Founder_Podcast_Ep48.mp4
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPreviewRatio("9:16")}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                    previewRatio === "9:16" ? "bg-blue-500/20 text-blue-400" : "text-zinc-400"
                  }`}
                >
                  9:16 Vertical
                </button>
                <button
                  onClick={() => setPreviewRatio("16:9")}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                    previewRatio === "16:9" ? "bg-blue-500/20 text-blue-400" : "text-zinc-400"
                  }`}
                >
                  16:9 Wide
                </button>
              </div>
            </div>

            <div className="grid lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/8">
              {/* Left candidate list */}
              <div className="lg:col-span-4 p-4 space-y-2.5 bg-[#0e1015]">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-zinc-300">AI Detected Moments</span>
                  <Badge variant="blue">Gemini Scored</Badge>
                </div>
                {[
                  { title: "Why 90% of Creators Quit Before Month 3", score: 92, time: "04:12 – 04:56", tag: "Podcast Highlight" },
                  { title: "The 3-Second Hook Formula Explained", score: 87, time: "18:40 – 19:22", tag: "Educational" },
                  { title: "Unpopular Take on Short-Form Retention", score: 84, time: "31:05 – 31:48", tag: "Opinion" },
                ].map((m, i) => (
                  <div
                    key={i}
                    className={`p-3 rounded-xl border transition-all ${
                      i === 0 ? "bg-blue-500/10 border-blue-500/30" : "bg-[#15171e] border-white/6"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-white truncate">{m.title}</span>
                      <span className="text-xs font-bold text-blue-400 shrink-0">{m.score}/100</span>
                    </div>
                    <div className="flex items-center justify-between mt-1.5 text-[11px] text-zinc-400">
                      <span>{m.time}</span>
                      <span>{m.tag}</span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Center Video Preview */}
              <div className="lg:col-span-5 p-6 flex flex-col items-center justify-center bg-[#090a0d]">
                <div
                  className={`relative rounded-2xl border border-white/15 bg-gradient-to-b from-zinc-900 to-black flex flex-col items-center justify-end p-5 overflow-hidden transition-all duration-300 ${
                    previewRatio === "9:16" ? "w-52 h-80" : "w-full h-64"
                  }`}
                >
                  <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_30%,rgba(59,130,246,0.2),transparent_65%)]" />
                  <div className="absolute top-3 left-3 flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-black/60 text-[10px] text-zinc-300">
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-400 animate-pulse" />
                    Active Speaker Crop
                  </div>
                  <div className="w-11 h-11 rounded-full bg-white/10 backdrop-blur-md border border-white/20 flex items-center justify-center mb-auto mt-16">
                    <Play className="w-4 h-4 text-white fill-white ml-0.5" />
                  </div>
                  <div className="relative z-10 text-center">
                    <p className="text-xs font-extrabold tracking-wide uppercase text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]">
                      MOST CREATORS{" "}
                      <span className="text-blue-400">QUIT</span> RIGHT HERE
                    </p>
                  </div>
                </div>
              </div>

              {/* Right Inspector */}
              <div className="lg:col-span-3 p-4 space-y-3 bg-[#0e1015]">
                <p className="text-xs font-semibold text-zinc-300">Export & Enhancements</p>
                {[
                  { label: "Voice Clarity Boost", status: "Enabled" },
                  { label: "Audio Loudness (-16 LUFS)", status: "Enabled" },
                  { label: "Bold Creator Captions", status: "Synced" },
                  { label: "Render Target", status: "1080p • 60fps" },
                ].map((item) => (
                  <div key={item.label} className="flex items-center justify-between p-2.5 rounded-xl bg-[#15171e] border border-white/6 text-xs">
                    <span className="text-zinc-400">{item.label}</span>
                    <span className="text-blue-400 font-medium">{item.status}</span>
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* How it Works */}
      <section id="how-it-works" className="py-20 px-5 border-t border-white/6">
        <div className="max-w-6xl mx-auto">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <Badge variant="blue" className="mb-3">Workflow</Badge>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
              From raw footage to ready-to-publish clips in four stages
            </h2>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { step: "01", title: "Upload & Probe", desc: "Drop MP4, MOV, MKV, WebM, or AVI. FFmpeg extracts metadata, waveforms, and thumbnails.", icon: Upload },
              { step: "02", title: "Transcribe & Score", desc: "Whisper/Gemini transcribes speech and scores hooks, storytelling, and standalone clarity.", icon: Sparkles },
              { step: "03", title: "Reframe & Edit", desc: "Fine-tune trims, splits, color, audio normalization, and animated captions on the timeline.", icon: Scissors },
              { step: "04", title: "Render & Export", desc: "Batch render real H.264/H.265 MP4 or MOV files up to 4K or download a single ZIP.", icon: Layers },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.step} className="p-5 rounded-2xl bg-[#111217] border border-white/8 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="w-9 h-9 rounded-xl bg-blue-500/15 border border-blue-500/25 flex items-center justify-center">
                      <Icon className="w-4 h-4 text-blue-400" />
                    </div>
                    <span className="text-xs font-mono text-zinc-500">{item.step}</span>
                  </div>
                  <h3 className="text-sm font-semibold">{item.title}</h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">{item.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Core Features */}
      <section id="features" className="py-20 px-5 border-t border-white/6 bg-[#0c0d11]">
        <div className="max-w-6xl mx-auto grid lg:grid-cols-3 gap-5">
          {[
            {
              icon: Sparkles,
              title: "AI Viral Clipping Engine",
              points: [
                "8-criteria scoring breakdown with transparent reasoning",
                "Filter by short, medium, or long duration & category",
                "Automatic or manual timestamp selection",
              ],
            },
            {
              icon: Scissors,
              title: "Non-Destructive Video Editor",
              points: [
                "Multi-track timeline with split, trim, merge, duplicate & undo/redo",
                "Brightness, contrast, saturation, exposure, blur, rotation & crop",
                "Voice enhancement, noise reduction & silence detection",
              ],
            },
            {
              icon: Wand2,
              title: "Auto Reframing & Thumbnail Studio",
              points: [
                "9:16, 16:9, 1:1, 4:5, and 4:3 instant aspect ratios",
                "Face detection framing with manual focus override",
                "Frame extractor + canvas thumbnail builder with PNG/JPG export",
              ],
            },
          ].map((feat) => {
            const Icon = feat.icon;
            return (
              <div key={feat.title} className="p-6 rounded-2xl bg-[#14161d] border border-white/8 space-y-4">
                <div className="w-10 h-10 rounded-xl bg-blue-500/15 border border-blue-500/25 flex items-center justify-center">
                  <Icon className="w-5 h-5 text-blue-400" />
                </div>
                <h3 className="text-base font-semibold">{feat.title}</h3>
                <ul className="space-y-2.5">
                  {feat.points.map((pt) => (
                    <li key={pt} className="flex items-start gap-2 text-xs text-zinc-400">
                      <Check className="w-3.5 h-3.5 text-blue-400 shrink-0 mt-0.5" />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      {/* Captions & Platforms */}
      <section id="captions" className="py-20 px-5 border-t border-white/6">
        <div className="max-w-6xl mx-auto grid lg:grid-cols-2 gap-10 items-center">
          <div className="space-y-4">
            <Badge variant="blue">Caption Studio</Badge>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
              Word-level captions across English, Hindi, and Hinglish
            </h2>
            <p className="text-sm text-zinc-400 leading-relaxed">
              Choose from 8 studio presets — Bold Creator, Minimal White, Karaoke, Neon, Podcast Pro, Gaming, Cinematic, and Educational — or customize fonts, strokes, shadows, and animations, and import/export SRT & VTT anytime.
            </p>
            <div className="flex flex-wrap gap-2 pt-2">
              {["Bold Creator", "Karaoke", "Podcast Pro", "Neon", "Cinematic", "Gaming"].map((p) => (
                <span key={p} className="px-3 py-1 rounded-lg bg-white/5 border border-white/10 text-xs text-zinc-300">
                  {p}
                </span>
              ))}
            </div>
          </div>

          <div className="p-6 rounded-2xl bg-[#111217] border border-white/8 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-300 mb-2">
              <Captions className="w-4 h-4 text-blue-400" /> Supported Social Formats
            </div>
            <div className="space-y-2">
              {PLATFORMS.map((pl) => (
                <div key={pl.name} className="flex items-center justify-between p-3 rounded-xl bg-[#171921] border border-white/6">
                  <div>
                    <p className="text-xs font-medium text-white">{pl.name}</p>
                    <p className="text-[11px] text-zinc-400">{pl.spec}</p>
                  </div>
                  <Badge variant="blue">{pl.ratio}</Badge>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="py-20 px-5 border-t border-white/6 bg-[#0c0d11]">
        <div className="max-w-6xl mx-auto">
          <div className="text-center max-w-xl mx-auto mb-12">
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">Transparent Creator Plans</h2>
            <p className="text-xs text-zinc-400 mt-2">Real backend usage tracking and plan limits enforced per workspace.</p>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { name: "Free", price: "$0", desc: "Test the pipeline", items: ["5 uploads / mo", "30 AI minutes", "1080p standard exports", "1 GB storage"] },
              { name: "Creator", price: "$19", desc: "For solo creators", items: ["30 uploads / mo", "180 AI minutes", "No watermark + Batch ZIP", "10 GB storage"], featured: true },
              { name: "Pro", price: "$49", desc: "For high-volume studios", items: ["150 uploads / mo", "600 AI minutes", "4K exports & priority", "50 GB storage"] },
              { name: "Team", price: "$129", desc: "For agencies & teams", items: ["500 uploads / mo", "2,000 AI minutes", "15 team seats", "200 GB shared storage"] },
            ].map((plan) => (
              <div
                key={plan.name}
                className={`p-5 rounded-2xl border flex flex-col justify-between ${
                  plan.featured
                    ? "bg-blue-500/10 border-blue-500/40"
                    : "bg-[#14161d] border-white/8"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold">{plan.name}</h3>
                    {plan.featured && <Badge variant="blue">Popular</Badge>}
                  </div>
                  <p className="text-2xl font-bold mt-3">
                    {plan.price}
                    <span className="text-xs font-normal text-zinc-400">/mo</span>
                  </p>
                  <p className="text-xs text-zinc-400 mt-1">{plan.desc}</p>
                  <ul className="mt-4 space-y-2">
                    {plan.items.map((it) => (
                      <li key={it} className="flex items-center gap-2 text-xs text-zinc-300">
                        <Check className="w-3.5 h-3.5 text-blue-400" /> {it}
                      </li>
                    ))}
                  </ul>
                </div>
                <Link href="/auth" className="mt-6 block">
                  <Button variant={plan.featured ? "primary" : "secondary"} className="w-full" size="sm">
                    Get Started
                  </Button>
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="py-20 px-5 border-t border-white/6">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-2xl font-semibold tracking-tight text-center mb-8">Frequently Asked Questions</h2>
          <div className="space-y-2.5">
            {FAQS.map((f, idx) => (
              <div key={f.q} className="rounded-2xl bg-[#111217] border border-white/8 overflow-hidden">
                <button
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                  className="w-full px-5 py-4 flex items-center justify-between text-left text-sm font-medium cursor-pointer"
                >
                  <span>{f.q}</span>
                  <ChevronDown className={`w-4 h-4 text-zinc-400 transition-transform ${openFaq === idx ? "rotate-180" : ""}`} />
                </button>
                {openFaq === idx && (
                  <p className="px-5 pb-4 text-xs text-zinc-400 leading-relaxed">{f.a}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-white/8 py-10 px-5 text-xs text-zinc-500">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-zinc-300 font-medium">
            <Film className="w-4 h-4 text-blue-400" /> CLIPFORGE — One Long Video. Endless Viral Moments.
          </div>
          <div className="flex items-center gap-5">
            <Link href="/dashboard" className="hover:text-white">Dashboard</Link>
            <Link href="/editor" className="hover:text-white">Editor</Link>
            <Link href="/templates" className="hover:text-white">Templates</Link>
            <Link href="/help" className="hover:text-white">Help Center</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
