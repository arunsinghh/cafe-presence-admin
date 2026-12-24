import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import {
  Camera,
  CameraOff,
  CheckCircle2,
  KeyRound,
  MessageCircle,
  QrCode,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Ticket,
  UserCheck,
  VideoOff
} from "lucide-react";

type JsQrFn = typeof import("jsqr").default;

interface NativeBarcodeDetector {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue?: string }>>;
}

import { apiMessage, voucherRedemptionAPI } from "../services/api";
import { useAuthStore } from "../store/auth.store";
import { hasPermission } from "../lib/permissions";
import type { Customer, CustomerVoucher, Voucher } from "../types";
import ErrorBanner from "../components/ErrorBanner";
import StatusBadge from "../components/StatusBadge";
import Loading from "../components/Loading";
import { formatDate, money } from "../lib/format";

type RedemptionStep = "SCAN" | "VERIFYING_QR" | "OTP_INPUT" | "REDEEMING" | "SUCCESS";
type CameraStatus = "IDLE" | "STARTING" | "ACTIVE" | "ERROR";

interface OtpDeliveryInfo {
  status?: string | null;
  channel?: string | null;
  maskedPhone?: string | null;
  message?: string;
}

export const extractTokenString = (raw: unknown): string => {
  if (!raw) return "";
  if (typeof raw !== "string") {
    if (typeof raw === "object") {
      const obj = raw as Record<string, unknown>;
      const candidate =
        obj.token ||
        obj.qrToken ||
        obj.sessionToken ||
        obj.qrData ||
        obj.code ||
        obj.sessionId;
      if (candidate) return extractTokenString(candidate);
    }
    return String(raw).trim();
  }

  let str = raw.trim();

  // Strip non-printable / control characters (such as \r, \n, \t, null bytes \0, \x00-\x1F, \x7F)
  str = str.replace(/[\x00-\x1F\x7F]/g, "").trim();

  // Strip AIM symbology prefix (e.g. "]Q1", "]Q2", "]Q3", "]C1")
  if (str.startsWith("]") && str.length > 3) {
    str = str.slice(3).trim();
  }

  // Strip wrapping quotes
  str = str.replace(/^["']+|["']+$/g, "").trim();

  // Check if string is a JSON object
  if (str.startsWith("{") && str.endsWith("}")) {
    try {
      const parsed = JSON.parse(str) as Record<string, unknown>;
      const extracted =
        parsed.token ||
        parsed.qrToken ||
        parsed.sessionToken ||
        parsed.qrData ||
        parsed.code ||
        parsed.sessionId;
      if (extracted) return extractTokenString(extracted);
    } catch {
      // ignore JSON parse error
    }
  }

  // Check if string is a URL containing token or code query param
  if (str.includes("?")) {
    try {
      const url = new URL(str.startsWith("http") ? str : `https://croto.local/${str}`);
      const param =
        url.searchParams.get("token") ||
        url.searchParams.get("qrToken") ||
        url.searchParams.get("sessionToken") ||
        url.searchParams.get("qrData") ||
        url.searchParams.get("code");
      if (param) return extractTokenString(param);
    } catch {
      // ignore URL parse error
    }
  }

  // Strip common prefixes like "REDEEM:", "TOKEN:", "QR:"
  if (str.includes(":")) {
    const parts = str.split(":");
    if (parts.length === 2 && ["REDEEM", "TOKEN", "QR"].includes(parts[0].toUpperCase())) {
      str = parts[1].trim();
    }
  }

  // If the token is a 64-character hex session token (ignoring case), normalize to lowercase
  if (/^[0-9a-fA-F]{64}$/.test(str)) {
    str = str.toLowerCase();
  }

  return str.trim();
};

function getLastFourDigits(maskedPhone?: string | null): string {
  if (!maskedPhone) return "";
  const trimmed = maskedPhone.trim();
  if (trimmed.length >= 4) {
    return trimmed.slice(-4);
  }
  return trimmed;
}

export default function VoucherRedemption() {
  const employee = useAuthStore((state) => state.employee);
  const canRedeem = hasPermission(employee, ["VOUCHER_REDEEM"]);

  const [step, setStep] = useState<RedemptionStep>("SCAN");
  const [error, setError] = useState("");

  // Camera & Manual input states
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>("IDLE");
  const [cameraError, setCameraError] = useState("");
  const [manualCode, setManualCode] = useState("");

  // Scanned / Verified data
  const [scannedQr, setScannedQr] = useState("");
  const [voucher, setVoucher] = useState<Voucher | null>(null);
  const [customer, setCustomer] = useState<
    (Pick<Customer, "id" | "name" | "phone"> & { maskedPhone?: string | null }) | null
  >(null);
  const [customerVoucher, setCustomerVoucher] = useState<CustomerVoucher | null>(null);
  const [otpDelivery, setOtpDelivery] = useState<OtpDeliveryInfo | null>(null);

  // OTP
  const [otp, setOtp] = useState("");
  const [otpExpiresAt, setOtpExpiresAt] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [redemptionTime, setRedemptionTime] = useState<string | null>(null);

  // Camera & Scan-Once Guards
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const scanActiveRef = useRef(false);
  const lastDecodeAtRef = useRef(0);
  const isProcessingRef = useRef(false);
  const rejectedTokensRef = useRef<Set<string>>(new Set());
  const barcodeDetectorRef = useRef<NativeBarcodeDetector | null>(null);
  const jsQrRef = useRef<JsQrFn | null>(null);
  const detectInFlightRef = useRef(false);

  const stopCamera = useCallback(() => {
    scanActiveRef.current = false;

    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }

    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore track stop failures
        }
      }
      streamRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.srcObject = null;
    }

    setCameraStatus("IDLE");
  }, []);

  // Common Token Validation Function (single API request per valid detected QR)
  const validateQrToken = useCallback(
    async (rawDecoded: unknown) => {
      if (!canRedeem) {
        setError("You do not have permission to scan or redeem customer vouchers.");
        return;
      }

      const token = extractTokenString(rawDecoded);
      if (!token) {
        setError("Detected QR code is empty or unreadable. Please scan a valid voucher QR.");
        return;
      }

      if (rejectedTokensRef.current.has(token)) {
        setError("This QR code is expired, invalid, or already used. Ask the customer to generate a new QR code.");
        return;
      }

      if (isProcessingRef.current) {
        return;
      }
      isProcessingRef.current = true;

      // Immediately stop any active camera stream before backend validation
      stopCamera();

      // 1. Move to validating state immediately
      setStep("VERIFYING_QR");
      setScannedQr(token);
      setError("");
      setOtpDelivery(null);

      // 2. Call authoritative backend validation API
      try {
        const result = await voucherRedemptionAPI.verifyQr(token);

        if (result && result.valid === false) {
          rejectedTokensRef.current.add(token);
          setError(result.message || "Invalid or expired QR code presented.");
          setStep("SCAN");
          isProcessingRef.current = false;
          return;
        }

        if (result.sessionToken) {
          setScannedQr(result.sessionToken);
        }
        setVoucher(result.voucher || result.customerVoucher?.voucher || null);
        setCustomer(result.customer || result.customerVoucher?.customer || null);
        setCustomerVoucher(result.customerVoucher || null);
        setOtpDelivery({
          status: result.otpDeliveryStatus ?? null,
          channel: result.otpDeliveryChannel ?? null,
          maskedPhone: result.maskedPhone ?? result.customer?.maskedPhone ?? null,
          message: result.message
        });
        setOtpExpiresAt(result.otpExpiresAt ?? null);
        setNowMs(Date.now());
        setStep("OTP_INPUT");
        isProcessingRef.current = false;
      } catch (err: unknown) {
        let userMessage = "Failed to verify customer QR code. Please scan again.";
        let isTerminalTokenFailure = false;

        if (axios.isAxiosError(err)) {
          const status = err.response?.status;
          const errData = err.response?.data as
            | {
                message?: string;
                errors?: { error?: string; expired?: boolean; otpDeliveryStatus?: string; maskedPhone?: string };
              }
            | undefined;
          const errorCode = errData?.errors?.error;
          const backendMsg = (errData?.message || "").toLowerCase();

          if (errorCode === "TOKEN_EXPIRED" || status === 410 || backendMsg.includes("expired")) {
            userMessage = "QR expired. Ask the customer to display the new QR.";
            isTerminalTokenFailure = true;
          } else if (
            errorCode === "VOUCHER_ALREADY_REDEEMED" ||
            errorCode === "TOKEN_ALREADY_SCANNED" ||
            status === 409 ||
            backendMsg.includes("already been redeemed") ||
            backendMsg.includes("already redeemed") ||
            backendMsg.includes("already been scanned")
          ) {
            userMessage = errData?.message || "Voucher has already been redeemed or scanned.";
            isTerminalTokenFailure = true;
          } else if (
            errorCode === "SESSION_CANCELLED" ||
            backendMsg.includes("cancelled")
          ) {
            userMessage = "Redemption session has been cancelled. Please generate a new QR.";
            isTerminalTokenFailure = true;
          } else if (
            errorCode === "TOKEN_INVALID" ||
            status === 404 ||
            backendMsg.includes("invalid")
          ) {
            userMessage = "Invalid redemption token. Please ask the customer to display their active voucher QR.";
            isTerminalTokenFailure = true;
          } else if (errData?.message) {
            userMessage = errData.message;
          }
        }

        if (isTerminalTokenFailure) {
          rejectedTokensRef.current.add(token);
        }

        setError(userMessage);
        setStep("SCAN");
        isProcessingRef.current = false;
      }
    },
    [canRedeem, stopCamera]
  );

  // Local frame scanning loop: fast-path native BarcodeDetector, fallback to downscaled canvas + dynamically loaded jsQR
  const scanFrame = useCallback(() => {
    if (!scanActiveRef.current) return;

    const video = videoRef.current;
    const canvas = canvasRef.current;
    const now = performance.now();

    if (
      video &&
      video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
      video.videoWidth > 0 &&
      video.videoHeight > 0 &&
      now - lastDecodeAtRef.current >= 150 &&
      !detectInFlightRef.current
    ) {
      lastDecodeAtRef.current = now;

      if (barcodeDetectorRef.current) {
        detectInFlightRef.current = true;
        barcodeDetectorRef.current
          .detect(video)
          .then((codes) => {
            if (!scanActiveRef.current) return;
            const rawValue = codes?.[0]?.rawValue?.trim();
            if (rawValue) {
              scanActiveRef.current = false;
              void validateQrToken(rawValue);
            }
          })
          .catch(() => {
            // Fall back to jsQR if native detector fails
            barcodeDetectorRef.current = null;
          })
          .finally(() => {
            detectInFlightRef.current = false;
          });
      } else if (canvas && jsQrRef.current) {
        const targetWidth = Math.min(video.videoWidth, 640);
        const scale = targetWidth / video.videoWidth;
        const targetHeight = Math.max(1, Math.round(video.videoHeight * scale));

        if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
          canvas.width = targetWidth;
          canvas.height = targetHeight;
        }

        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const decoded = jsQrRef.current(imageData.data, imageData.width, imageData.height, {
            inversionAttempts: "attemptBoth"
          });

          if (decoded?.data && decoded.data.trim()) {
            scanActiveRef.current = false;
            void validateQrToken(decoded.data);
            return;
          }
        }
      }
    }

    if (scanActiveRef.current) {
      rafIdRef.current = requestAnimationFrame(scanFrame);
    }
  }, [validateQrToken]);

  const startCamera = useCallback(async () => {
    if (!canRedeem || isProcessingRef.current) return;

    setError("");
    setCameraError("");

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
      setCameraStatus("ERROR");
      setCameraError(
        "Camera access is unavailable in this browser or context. Ensure HTTPS is active or use Manual Token Entry."
      );
      return;
    }

    stopCamera();
    setCameraStatus("STARTING");

    // Prepare native BarcodeDetector fast-path or lazily load jsQR fallback
    const DetectorCtor = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => NativeBarcodeDetector }).BarcodeDetector;
    if (DetectorCtor && !barcodeDetectorRef.current) {
      try {
        barcodeDetectorRef.current = new DetectorCtor({ formats: ["qr_code"] });
      } catch {
        barcodeDetectorRef.current = null;
      }
    }

    const decoderPromise =
      !barcodeDetectorRef.current && !jsQrRef.current
        ? import("jsqr").then((mod) => {
            jsQrRef.current = mod.default;
          })
        : Promise.resolve();

    try {
      let mediaStream: MediaStream;
      try {
        mediaStream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
            height: { ideal: 720 }
          },
          audio: false
        });
      } catch (constraintErr: unknown) {
        const errName = constraintErr instanceof Error ? constraintErr.name : "";
        if (errName === "OverconstrainedError" || errName === "ConstraintNotSatisfiedError") {
          mediaStream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false
          });
        } else {
          throw constraintErr;
        }
      }

      await decoderPromise;
      streamRef.current = mediaStream;
      setCameraStatus("ACTIVE");

      // Attach stream once video element renders
      requestAnimationFrame(async () => {
        const video = videoRef.current;
        if (!video || !streamRef.current) {
          stopCamera();
          return;
        }
        video.srcObject = streamRef.current;
        try {
          await video.play();
        } catch {
          // autoplay may resolve via onLoadedMetadata
        }
        scanActiveRef.current = true;
        lastDecodeAtRef.current = 0;
        rafIdRef.current = requestAnimationFrame(scanFrame);
      });
    } catch (err: unknown) {
      stopCamera();
      setCameraStatus("ERROR");
      const errName = err instanceof Error ? err.name : "";

      if (errName === "NotAllowedError" || errName === "PermissionDeniedError") {
        setCameraError(
          "Camera permission was denied. Allow camera access in your browser site settings and click Scan using Camera again."
        );
      } else if (errName === "NotFoundError" || errName === "DevicesNotFoundError") {
        setCameraError(
          "No camera hardware was detected on this device. Connect a camera or use Manual Token Entry."
        );
      } else if (errName === "NotReadableError" || errName === "TrackStartError") {
        setCameraError(
          "Camera is currently in use by another application or could not be accessed."
        );
      } else {
        setCameraError(
          err instanceof Error && err.message
            ? `Unable to start camera: ${err.message}`
            : "Unable to access device camera. Use Manual Token Entry below."
        );
      }
    }
  }, [canRedeem, scanFrame, stopCamera]);

  // Always stop camera streams immediately when unmounting or hiding page
  useEffect(() => {
    const handlePageHide = () => stopCamera();
    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopCamera();
      }
    };

    window.addEventListener("pagehide", handlePageHide);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      stopCamera();
    };
  }, [stopCamera]);

  // Ensure camera is stopped whenever leaving SCAN step
  useEffect(() => {
    if (step !== "SCAN") {
      stopCamera();
    }
  }, [step, stopCamera]);

  // Handle Fallback Manual Token submission
  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    await validateQrToken(manualCode.trim());
  };

  // Live 1-second expiry countdown while in OTP_INPUT step
  useEffect(() => {
    if (step !== "OTP_INPUT" || !otpExpiresAt) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [step, otpExpiresAt]);

  const otpExpiryMs = otpExpiresAt ? Date.parse(otpExpiresAt) : NaN;
  const otpRemainingSeconds = Number.isFinite(otpExpiryMs)
    ? Math.max(0, Math.ceil((otpExpiryMs - nowMs) / 1000))
    : null;
  const isOtpExpired = otpRemainingSeconds !== null && otpRemainingSeconds <= 0;

  // Step 2: Redeem with Customer OTP
  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canRedeem || step === "REDEEMING") return;

    const cleanOtp = otp.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError("Please enter the exact 6-digit verification code provided by the customer.");
      return;
    }

    if (isOtpExpired) {
      setError("Verification code has expired. Cancel and ask the customer to generate a new QR code.");
      return;
    }

    setStep("REDEEMING");
    setError("");

    try {
      const response = await voucherRedemptionAPI.redeem({
        customerVoucherId: customerVoucher?.id,
        qrData: scannedQr,
        otp: cleanOtp
      });

      if (response && response.success === false) {
        setError(response.message || "Invalid OTP or redemption failed.");
        setStep("OTP_INPUT");
        return;
      }

      setRedemptionTime(response.redeemedAt || new Date().toISOString());
      setStep("SUCCESS");
    } catch (err) {
      setError(apiMessage(err, "Redemption failed. Verify code with customer and try again."));
      setStep("OTP_INPUT");
    }
  };

  // Reset all state for next customer
  const resetAll = () => {
    stopCamera();
    isProcessingRef.current = false;
    setStep("SCAN");
    setError("");
    setCameraError("");
    setManualCode("");
    setScannedQr("");
    setVoucher(null);
    setCustomer(null);
    setCustomerVoucher(null);
    setOtpDelivery(null);
    setOtp("");
    setOtpExpiresAt(null);
    setRedemptionTime(null);
  };

  if (!canRedeem) {
    return (
      <div className="premium-card p-8 text-center max-w-lg mx-auto space-y-3">
        <ShieldAlert size={36} className="mx-auto text-accent-red" />
        <h1 className="font-display text-xl font-semibold">Access Restricted</h1>
        <p className="text-sm text-text-secondary">
          Your account does not have voucher redemption permission (`VOUCHER_REDEEM`). Contact an administrator.
        </p>
      </div>
    );
  }

  const maskedEnding = getLastFourDigits(otpDelivery?.maskedPhone);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-accent-gold">
            Counter / Rewards
          </p>
          <h1 className="page-title">Voucher Redemption</h1>
          <p className="mt-2 muted">
            Scan the customer voucher QR code with your camera and verify the WhatsApp OTP to redeem.
          </p>
        </div>

        <div className="flex gap-2">
          <button type="button" onClick={resetAll} className="ghost-button">
            <RotateCcw size={16} />
            Reset
          </button>
        </div>
      </div>

      <ErrorBanner message={error} />

      {/* Process Flow Progress Bar */}
      <div className="premium-card p-4">
        <div className="grid grid-cols-3 gap-2 text-center text-xs font-semibold">
          <div
            className={`rounded-input p-2.5 transition ${
              step === "SCAN" || step === "VERIFYING_QR"
                ? "border border-accent-gold bg-accent-gold/10 text-accent-gold"
                : "bg-background text-text-secondary"
            }`}
          >
            1. Scan Customer QR
          </div>
          <div
            className={`rounded-input p-2.5 transition ${
              step === "OTP_INPUT" || step === "REDEEMING"
                ? "border border-accent-gold bg-accent-gold/10 text-accent-gold"
                : "bg-background text-text-secondary"
            }`}
          >
            2. Customer OTP
          </div>
          <div
            className={`rounded-input p-2.5 transition ${
              step === "SUCCESS"
                ? "border border-accent-green bg-accent-green/10 text-accent-green"
                : "bg-background text-text-secondary"
            }`}
          >
            3. Verified & Redeemed
          </div>
        </div>
      </div>

      {/* Step 1: Camera QR Scanner */}
      {step === "SCAN" && (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Primary: Camera QR Scanner */}
          <div className="premium-card p-6 flex flex-col justify-between space-y-5">
            <div>
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-3">
                  <div className="rounded-xl border border-accent-gold/30 bg-accent-gold/10 p-3 text-accent-gold">
                    <Camera size={24} />
                  </div>
                  <div>
                    <h2 className="font-display text-xl font-semibold">Camera QR Scanner</h2>
                    <p className="text-xs text-text-secondary">
                      Scan the voucher QR shown on the customer's app
                    </p>
                  </div>
                </div>

                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium border ${
                    cameraStatus === "ACTIVE"
                      ? "bg-accent-green/15 text-accent-green border-accent-green/30"
                      : cameraStatus === "ERROR"
                      ? "bg-accent-red/15 text-accent-red border-accent-red/30"
                      : "bg-surface text-text-secondary border-border"
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      cameraStatus === "ACTIVE"
                        ? "bg-accent-green animate-pulse"
                        : cameraStatus === "ERROR"
                        ? "bg-accent-red"
                        : "bg-text-secondary"
                    }`}
                  />
                  {cameraStatus === "ACTIVE"
                    ? "Camera Live"
                    : cameraStatus === "STARTING"
                    ? "Starting…"
                    : cameraStatus === "ERROR"
                    ? "Unavailable"
                    : "Standby"}
                </span>
              </div>

              {cameraError && (
                <div className="mb-4 rounded-input border border-accent-red/30 bg-accent-red/10 p-3.5 text-xs text-accent-red flex items-start gap-2.5">
                  <VideoOff size={16} className="shrink-0 mt-0.5" />
                  <span>{cameraError}</span>
                </div>
              )}

              {/* Camera Preview Box */}
              <div className="relative overflow-hidden rounded-input border border-border bg-background aspect-video flex items-center justify-center">
                {cameraStatus === "ACTIVE" || cameraStatus === "STARTING" ? (
                  <>
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      autoPlay
                      className="h-full w-full object-cover"
                    />
                    {/* Viewfinder Frame */}
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <div className="h-44 w-44 rounded-2xl border-2 border-accent-gold/70 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
                    </div>
                  </>
                ) : (
                  <div className="p-6 text-center space-y-3">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-border bg-surface text-accent-gold/70">
                      <QrCode size={24} />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-text-primary">Camera is off</p>
                      <p className="text-xs text-text-secondary mt-1 max-w-xs mx-auto">
                        Click "Scan using Camera" below when the customer is ready to show their voucher QR code.
                      </p>
                    </div>
                  </div>
                )}

                <canvas ref={canvasRef} className="hidden" />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              {cameraStatus === "ACTIVE" || cameraStatus === "STARTING" ? (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="danger-button w-full"
                >
                  <CameraOff size={16} />
                  Stop Camera
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  className="gold-button w-full"
                >
                  <Camera size={16} />
                  Scan using Camera
                </button>
              )}
            </div>
          </div>

          {/* Fallback: Manual Token Entry */}
          <div className="premium-card p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-3 mb-4">
                <div className="rounded-xl border border-border bg-surface p-3 text-text-secondary">
                  <QrCode size={24} />
                </div>
                <div>
                  <h2 className="font-display text-xl font-semibold">Manual Token Entry</h2>
                  <p className="text-xs text-text-secondary">
                    Fallback option if camera is unavailable
                  </p>
                </div>
              </div>

              <form onSubmit={(e) => void handleManualSubmit(e)} className="space-y-4">
                <div>
                  <label className="block text-xs uppercase tracking-wider text-text-secondary mb-2">
                    QR Token String / Voucher Code
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 64-character token or voucher code"
                    value={manualCode}
                    onChange={(e) => setManualCode(e.target.value)}
                    className="premium-input font-mono text-sm py-3"
                  />
                </div>

                <button
                  type="submit"
                  disabled={!manualCode.trim()}
                  className="gold-button w-full py-3"
                >
                  <ShieldCheck size={16} />
                  Validate QR Token
                </button>
              </form>
            </div>

            <div className="rounded-input border border-border bg-background p-4 mt-6">
              <p className="font-mono text-xs uppercase text-accent-gold mb-1">Security Rule</p>
              <p className="text-xs text-text-secondary leading-relaxed">
                Voucher redemption requires customer QR verification followed by a one-time password (OTP) sent to the customer's registered WhatsApp number.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Verifying QR Loading State */}
      {step === "VERIFYING_QR" && (
        <div className="premium-card p-12 text-center">
          <Loading label="Validating voucher QR with server..." />
        </div>
      )}

      {/* Step 2: Verified Details & OTP Input */}
      {(step === "OTP_INPUT" || step === "REDEEMING") && (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Customer & Voucher Details */}
          <div className="premium-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="rounded-xl border border-accent-gold/20 bg-accent-gold/10 p-2.5 text-accent-gold">
                  <Ticket size={20} />
                </div>
                <div>
                  <h2 className="font-display text-xl font-semibold">
                    {voucher?.name || "Member Voucher"}
                  </h2>
                  <p className="font-mono text-xs text-accent-gold">
                    {voucher?.code || "QR Verified"}
                  </p>
                </div>
              </div>
              <StatusBadge value={customerVoucher?.status || voucher?.status || "ACTIVE"} />
            </div>

            <p className="text-sm text-text-secondary">
              {voucher?.description || "Customer reward offer validated."}
            </p>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <div className="rounded-input bg-background p-3">
                <p className="text-[10px] uppercase text-text-secondary">Reward Value</p>
                <p className="mt-1 font-mono text-base font-semibold text-accent-gold">
                  {voucher?.type === "PERCENTAGE"
                    ? `${voucher.value ?? 0}% OFF`
                    : voucher?.value != null
                    ? money(voucher.value)
                    : "Perk"}
                </p>
              </div>

              <div className="rounded-input bg-background p-3">
                <p className="text-[10px] uppercase text-text-secondary">Valid Until</p>
                <p className="mt-1 text-xs text-text-secondary">
                  {formatDate(voucher?.expiresAt)}
                </p>
              </div>
            </div>

            {customer && (
              <div className="border-t border-border pt-4">
                <div className="flex items-center gap-2 mb-2 text-xs uppercase tracking-wider text-text-secondary font-semibold">
                  <UserCheck size={15} className="text-accent-gold" />
                  Verified Customer
                </div>
                <div className="rounded-input bg-background p-3">
                  <p className="font-medium text-sm text-text-primary">{customer.name}</p>
                  <p className="font-mono text-xs text-text-secondary mt-0.5">
                    {otpDelivery?.maskedPhone || customer.phone}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* OTP Input Form */}
          <div className="premium-card p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-3 mb-4">
                <div className="rounded-xl border border-accent-gold/20 bg-accent-gold/10 p-2.5 text-accent-gold">
                  <KeyRound size={20} />
                </div>
                <div>
                  <h2 className="font-display text-xl font-semibold">Customer OTP</h2>
                  <p className="text-xs text-text-secondary">
                    Verify the 6-digit code sent to the customer
                  </p>
                </div>
              </div>

              {/* WhatsApp Delivery Confirmation Banner */}
              {otpDelivery?.status === "SENT" ? (
                <div className="mb-4 rounded-input border border-accent-green/30 bg-accent-green/10 p-3 text-xs text-accent-green flex items-center gap-2.5">
                  <MessageCircle size={16} className="shrink-0" />
                  <span>
                    OTP sent to WhatsApp number ending in{" "}
                    <strong className="font-mono">{maskedEnding || "XXXX"}</strong>.
                  </span>
                </div>
              ) : otpDelivery?.status === "DISABLED" ? (
                <div className="mb-4 rounded-input border border-accent-gold/30 bg-accent-gold/10 p-3 text-xs text-accent-gold">
                  {otpDelivery.message || "QR verified. WhatsApp OTP delivery is currently disabled on the server."}
                </div>
              ) : null}

              <form onSubmit={(e) => void handleRedeem(e)} className="space-y-4">
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <label className="block text-xs uppercase tracking-wider text-text-secondary">
                      Enter 6-Digit Verification Code
                    </label>
                    {otpRemainingSeconds !== null && (
                      <span
                        className={`font-mono text-xs ${
                          isOtpExpired ? "text-accent-red font-semibold" : "text-accent-gold"
                        }`}
                      >
                        {isOtpExpired
                          ? "Expired"
                          : `Expires in ${Math.floor(otpRemainingSeconds / 60)}:${String(
                              otpRemainingSeconds % 60
                            ).padStart(2, "0")}`}
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="\d{6}"
                    minLength={6}
                    maxLength={6}
                    autoComplete="one-time-code"
                    autoFocus
                    required
                    placeholder="000000"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    disabled={step === "REDEEMING" || isOtpExpired}
                    className="premium-input font-mono text-2xl tracking-[0.5em] text-center"
                  />
                  <p className="text-xs text-text-secondary mt-2 text-center">
                    {isOtpExpired
                      ? "Code expired. Click Cancel & Rescan and ask the customer to generate a new QR."
                      : "Ask the customer for the 6-digit verification code displayed in their app."}
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={!/^\d{6}$/.test(otp) || isOtpExpired || step === "REDEEMING"}
                  className="gold-button w-full"
                >
                  {step === "REDEEMING" ? (
                    <>
                      <RefreshCw size={16} className="animate-spin" />
                      Verifying & Redeeming…
                    </>
                  ) : (
                    <>
                      <ShieldCheck size={16} />
                      Verify & Redeem Voucher
                    </>
                  )}
                </button>
              </form>
            </div>

            <div className="mt-6 flex justify-between border-t border-border pt-4">
              <button
                type="button"
                onClick={resetAll}
                disabled={step === "REDEEMING"}
                className="ghost-button"
              >
                Cancel & Rescan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Step 3: Success Confirmation */}
      {step === "SUCCESS" && (
        <div className="premium-card p-10 text-center max-w-xl mx-auto space-y-5">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-accent-green/30 bg-accent-green/10 text-accent-green">
            <CheckCircle2 size={36} />
          </div>

          <div>
            <h2 className="font-display text-2xl font-semibold">Voucher Redeemed Successfully!</h2>
            <p className="text-sm text-text-secondary mt-1">
              The redemption has been validated and recorded on the ledger.
            </p>
          </div>

          <div className="rounded-input border border-border bg-background p-4 text-left space-y-2">
            <div className="flex justify-between text-xs">
              <span className="text-text-secondary">Voucher</span>
              <span className="font-mono text-accent-gold">{voucher?.code || "—"}</span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-text-secondary">Customer</span>
              <span className="font-medium">{customer?.name || "Customer"}</span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-text-secondary">Redemption Time</span>
              <span className="font-mono text-text-secondary">{formatDate(redemptionTime)}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={resetAll}
            className="gold-button w-full"
          >
            Redeem Another Voucher
          </button>
        </div>
      )}
    </div>
  );
}
