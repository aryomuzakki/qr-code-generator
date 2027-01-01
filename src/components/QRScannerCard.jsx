"use client";

import { useState, useEffect, useRef } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { CameraOffIcon, FlashlightIcon as FlashlightOnIcon, Copy, ExternalLink, Loader2Icon, UploadIcon, CameraIcon, FlashlightOffIcon, RotateCcwIcon, ClipboardPasteIcon, CircleCheckIcon, ImageDownIcon } from "lucide-react"
import { Textarea } from "./ui/textarea"
import QrScanner from "qr-scanner"
import throttle from "lodash.throttle"
import { copyToClipboard, isSafeLink } from "@/lib/utils"
import { toast } from "sonner"
import debounce from "lodash.debounce"
import { ThemeToggle } from "./ThemeToggle"
import { decodeQRImage, toImageDataUrl, MAX_IMAGE_BYTES } from "@/lib/qrSource"


export default function QRScannerCard() {
  const videoRef = useRef(null)
  const fileInputRef = useRef(null)
  const scannerRef = useRef(null)
  const stopLaterRef = useRef(null)
  const lastCameraResultRef = useRef('')
  const [scannedResult, setScannedResult] = useState('')
  const [scanCount, setScanCount] = useState(0)
  const [expandedResult, setExpandedResult] = useState(false)
  const [isScanning, setIsScanning] = useState(false)
  const [facingMode, setFacingMode] = useState("environment")
  const [cameraList, setCameraList] = useState([])
  const [isFlashExist, setIsFlashExist] = useState(false)
  const [flashOn, setFlashOn] = useState(false)
  const [loadingScanner, setLoadingScanner] = useState(true)
  const [imageText, setImageText] = useState('')
  const [isDragging, setIsDragging] = useState(false)

  // only touches refs and state setters, so the listeners registered once can call it
  const showResult = (data) => {
    setScannedResult(data);
    // remounts the highlight so its animation plays again
    setScanCount((count) => count + 1);
    toast.success("QR Scanned");
  }

  const stopCamera = () => {
    stopLaterRef.current?.cancel();
    scannerRef.current?.stop();
    setIsScanning(false);
    setLoadingScanner(false);
    setFlashOn(false);
  }

  const startScanning = async () => {
    const qrScanner = scannerRef.current;
    if (!qrScanner) return;

    stopLaterRef.current?.cancel();
    lastCameraResultRef.current = '';
    setLoadingScanner(true);

    try {
      await qrScanner.start();
      // stopped or left the page while the camera was still opening
      if (scannerRef.current !== qrScanner || !videoRef.current?.srcObject) return;

      setIsScanning(true);
      QrScanner.listCameras(true).then(setCameraList);
      qrScanner.hasFlash().then(setIsFlashExist);
    } catch (err) {
      if (scannerRef.current !== qrScanner) return;

      // qr-scanner throws strings, the browser throws Error objects
      const message = String(err?.message || err);
      console.error("Error while trying to start QR Scanner", message);

      if (!message.toLowerCase().includes("camera not found")) {
        toast.error("Error while trying to start QR Scanner. Err: " + message);
        return;
      }

      const permission = await navigator.permissions?.query({ name: "camera" }).catch(() => null);
      toast.error(permission?.state === "denied"
        ? "Camera access is denied. Reset the camera permission in your browser settings, or scan an image instead."
        : "No camera available. You can still upload, paste or drop an image.");
    } finally {
      if (scannerRef.current === qrScanner) setLoadingScanner(false);
    }
  }

  useEffect(() => {
    // stop the camera a while after the code was last seen
    const stopLater = debounce(stopCamera, 6000)

    const handleResult = throttle((scanResult) => {
      // the camera keeps seeing the same code, so announce it only once
      if (scanResult.data !== lastCameraResultRef.current) {
        lastCameraResultRef.current = scanResult.data;
        showResult(scanResult.data);
      }
      stopLater();
    }, 3000, { trailing: false })

    const qrScanner = new QrScanner(videoRef.current, handleResult, {
      returnDetailedScanResult: true,
      highlightScanRegion: true,
      highlightCodeOutline: true,
    });

    scannerRef.current = qrScanner;
    stopLaterRef.current = stopLater;
    startScanning();

    return () => {
      handleResult.cancel();
      stopLater.cancel();
      qrScanner.destroy();
      qrScanner.$overlay?.remove();
      scannerRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const scanImageSource = async (source) => {
    if (source instanceof Blob && source.size > MAX_IMAGE_BYTES) {
      toast.error("Sorry, image file size must be under 10mb");
      return;
    }

    try {
      const data = await decodeQRImage(source);
      // a running camera could otherwise replace this result
      stopCamera();
      setImageText('');
      showResult(data);
    } catch (err) {
      toast.error(err?.message === "invalid-image" ? "That is not a readable image" : "QR Code Not Found");
    }
  }

  const scanImageText = (text) => {
    const dataUrl = toImageDataUrl(text);
    if (dataUrl) {
      scanImageSource(dataUrl);
    } else if (/^\s*https?:\/\//i.test(text)) {
      toast.error("Web links are not loaded. Copy or save the image itself instead.");
    } else {
      toast.error("Not an image data URL or base64 image");
    }
  }

  // handles both paste (clipboardData) and drop (dataTransfer)
  const scanTransfer = (transfer) => {
    const file = Array.from(transfer?.files || []).find((item) => item.type.startsWith("image/"));
    if (file) {
      scanImageSource(file);
      return;
    }

    const text = transfer?.getData("text/uri-list") || transfer?.getData("text/plain");
    if (text) {
      scanImageText(text);
    } else {
      toast.error("No image found");
    }
  }

  useEffect(() => {
    const handlePaste = (ev) => {
      // leave normal pasting into text fields alone
      const isTyping = ev.target.closest?.("input, textarea, [contenteditable='true']");
      if (isTyping && !ev.clipboardData.files.length) return;
      ev.preventDefault();
      scanTransfer(ev.clipboardData);
    }

    const handleDragOver = (ev) => {
      ev.preventDefault(); // without this the browser opens the dropped file
      ev.dataTransfer.dropEffect = "copy";
      setIsDragging(true);
    }

    const handleDragLeave = (ev) => {
      // relatedTarget is empty only when the pointer leaves the window
      if (!ev.relatedTarget) setIsDragging(false);
    }

    const handleDrop = (ev) => {
      ev.preventDefault();
      setIsDragging(false);
      scanTransfer(ev.dataTransfer);
    }

    const handleDragEnd = () => setIsDragging(false);

    const listeners = {
      paste: handlePaste,
      dragover: handleDragOver,
      dragleave: handleDragLeave,
      drop: handleDrop,
      dragend: handleDragEnd,
    }
    Object.entries(listeners).forEach(([name, listener]) => window.addEventListener(name, listener));

    return () => {
      Object.entries(listeners).forEach(([name, listener]) => window.removeEventListener(name, listener));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // for touch devices, which have no Ctrl+V or drag and drop
  const pasteFromClipboard = async () => {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imageType = item.types.find((type) => type.startsWith("image/"));
        if (imageType) {
          scanImageSource(await item.getType(imageType));
          return;
        }
      }
      for (const item of items) {
        if (item.types.includes("text/plain")) {
          scanImageText(await (await item.getType("text/plain")).text());
          return;
        }
      }
      toast.error("No image in the clipboard");
    } catch (err) {
      console.error(err?.message || err);
      toast.error("Cannot read the clipboard. Allow the permission, or press Ctrl+V.");
    }
  }

  const submitImageText = (ev) => {
    ev.preventDefault();
    if (imageText.trim()) scanImageText(imageText);
  }

  const toggleScanning = async () => {
    if (isScanning) {
      stopCamera();
    } else {
      await startScanning();
    }
  }

  const toggleFlash = async () => {
    try {
      if (flashOn) {
        await scannerRef.current.turnFlashOff();
      } else {
        await scannerRef.current.turnFlashOn();
      }
      setFlashOn(!flashOn)
    } catch (err) {
      console.error("Error while trying to toggle flash", err);
      toast.error("Cannot toggle the flashlight");
    }
  }

  const switchCamera = async () => {
    const newPreferredCamera = facingMode === "user" ? "environment" : "user";
    try {
      await scannerRef.current.setCamera(newPreferredCamera);
      setFacingMode(newPreferredCamera);
      setFlashOn(false);
      setIsFlashExist(await scannerRef.current.hasFlash());
    } catch (err) {
      console.error("Error while trying to switch camera", err);
    }
  }

  const uploadImage = () => {
    fileInputRef.current.click();
  }

  const scanUploadedImage = (ev) => {
    const file = ev.target.files[0];
    // allows picking the same file again
    ev.target.value = "";
    if (file) scanImageSource(file);
  }

  const copyText = async () => {
    if (await copyToClipboard(scannedResult) === false) {
      toast.error("Cannot copy the text");
    } else {
      toast.success("Text Copied");
    }
  }

  return (
    <div className="flex flex-col">
      <Card className="flex-grow relative overflow-hidden border-0 border-none rounded-none">
        <CardHeader className="absolute top-0 left-0 right-0 z-10 bg-background border rounded-b-xl py-2.5">
          <div className="flex justify-between items-center">
            <CardTitle className="text-lg">
              QR Code Scanner
            </CardTitle>
            <ThemeToggle />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="w-full h-dvh flex justify-center relative">
            <div className="bg-muted-foreground w-full flex items-center justify-center">
              {!isScanning && (
                <div className="absolute inset-0 overflow-y-auto text-muted text-sm">
                  {/* the padding keeps this clear of the header, result box and side buttons */}
                  <div className="min-h-full flex flex-col gap-2 items-center justify-center px-20 pt-16 pb-28">
                    {loadingScanner ? (
                      <>
                        <Loader2Icon className="size-16 animate-spin" />
                        <p>Starting Scanner</p>
                      </>
                    ) : (
                      <>
                        <CameraOffIcon className="w-16 h-16" />
                        <p>Scanner Currently Off</p>
                        <Button variant="outline" className="text-foreground mt-2" onClick={startScanning}>
                          <CameraIcon className="mr-2 size-4" />Start Scan
                        </Button>
                      </>
                    )}

                    <div className="w-full max-w-xs flex flex-col gap-2 mt-4">
                      <p className="text-center text-xs">or scan from an image</p>
                      <div className="flex flex-wrap justify-center gap-2">
                        <Button variant="outline" size="sm" className="text-foreground" onClick={uploadImage}>
                          <UploadIcon className="mr-2 size-4" />Upload
                        </Button>
                        <Button variant="outline" size="sm" className="text-foreground" onClick={pasteFromClipboard}>
                          <ClipboardPasteIcon className="mr-2 size-4" />Paste
                        </Button>
                      </div>
                      <p className="text-center text-xs">You can also drop an image here or press Ctrl+V</p>
                      <form onSubmit={submitImageText} className="flex flex-col gap-2 mt-2">
                        <Textarea
                          aria-label="Image data URL or base64"
                          placeholder="Paste a data URL or base64 image"
                          className="min-h-16 bg-background text-foreground text-xs break-all"
                          spellCheck={false}
                          value={imageText}
                          onChange={(ev) => setImageText(ev.target.value)}
                        />
                        <Button type="submit" variant="outline" size="sm" className="text-foreground" disabled={!imageText.trim()}>
                          Decode Text
                        </Button>
                      </form>
                    </div>
                  </div>
                </div>
              )}
              <input type="file" accept="image/*" ref={fileInputRef} className="hidden" onChange={scanUploadedImage} />
              <video className={isScanning ? "" : "-z-10"} ref={videoRef}></video>
            </div>
            <div className="absolute bottom-28 left-2 right-2 flex justify-between dark">
              <div className="flex flex-col gap-4">
                <Button
                  size="icon"
                  variant="ghost"
                  // className="size-14 [&_svg]:size-6 rounded-full bg-transparent bg-[radial-gradient(circle,_rgba(0,0,0,0.7)_0%,_rgba(0,0,0,0.20)_30%,_rgba(0,0,0,0)_60%)] hover:bg-secondary/15 hover:backdrop-blur-[2px] text-foreground border border-foreground shadow-[inset_0_0_10px_0px_#00000080,_0_0_10px_0px_#00000080]"
                  className="size-14 [&_svg]:size-6 rounded-full bg-secondary/30 disabled:opacity-25 hover:bg-secondary/40 backdrop-blur-[2px] text-foreground border border-foreground shadow-[0_0_10px_0px_#00000020]"
                  onClick={toggleScanning}
                  title="Toggle Scanning Start/Stop"
                >
                  {isScanning ? <CameraIcon className="svg" /> : <CameraOffIcon className="svg" />}
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  // className="size-14 [&_svg]:size-6 rounded-full bg-transparent bg-[radial-gradient(circle,_rgba(0,0,0,0.7)_0%,_rgba(0,0,0,0.20)_30%,_rgba(0,0,0,0)_60%)] hover:bg-secondary/15 hover:backdrop-blur-[2px] text-foreground border border-foreground shadow-[inset_0_0_10px_0px_#00000080,_0_0_10px_0px_#00000080]"
                  className="size-14 [&_svg]:size-6 rounded-full bg-secondary/30 disabled:opacity-25 hover:bg-secondary/40 backdrop-blur-[2px] text-foreground border border-foreground shadow-[0_0_10px_0px_#00000020]"
                  onClick={uploadImage}
                  title="Upload QR Code from Gallery or File"
                // disabled
                >
                  <UploadIcon className="svg" />
                </Button>
              </div>
              <div className="flex flex-col gap-4">
                <Button
                  size="icon"
                  variant="ghost"
                  // className="size-14 [&_svg]:size-6 rounded-full bg-transparent bg-[radial-gradient(circle,_rgba(0,0,0,0.7)_0%,_rgba(0,0,0,0.20)_30%,_rgba(0,0,0,0)_60%)] hover:bg-secondary/15 hover:backdrop-blur-[2px] text-foreground border border-foreground shadow-[inset_0_0_10px_0px_#00000080,_0_0_10px_0px_#00000080]"
                  className="size-14 [&_svg]:size-6 rounded-full bg-secondary/30 disabled:opacity-25 hover:bg-secondary/40 backdrop-blur-[2px] text-foreground border border-foreground shadow-[0_0_10px_0px_#00000020]"
                  onClick={toggleFlash}
                  title="Toggle Flashlight On/Off"
                  {...isFlashExist ? {} : { disabled: "disabled" }}
                >
                  {flashOn ? <FlashlightOnIcon className="svg" /> : <FlashlightOffIcon className="svg" />}
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  // className="size-14 [&_svg]:size-6 rounded-full bg-transparent bg-[radial-gradient(circle,_rgba(0,0,0,0.7)_0%,_rgba(0,0,0,0.20)_30%,_rgba(0,0,0,0)_60%)] hover:bg-secondary/15 hover:backdrop-blur-[2px] text-foreground border border-foreground shadow-[inset_0_0_10px_0px_#00000080,_0_0_10px_0px_#00000080]"
                  className="size-14 [&_svg]:size-6 rounded-full bg-secondary/30 disabled:opacity-25 hover:bg-secondary/40 backdrop-blur-[2px] text-foreground border border-foreground shadow-[0_0_10px_0px_#00000020]"
                  onClick={switchCamera}
                  title="Switch Camera"
                  {...cameraList.length > 1 ? {} : { disabled: "disabled" }}
                >
                  <RotateCcwIcon className="svg" />
                </Button>
              </div>


            </div>
          </div>
          <Card className={`absolute rounded-b-none border-b-0 bottom-0 left-0 right-0 ${expandedResult ? "" : "h-24"}`}>
            {scanCount > 0 && (
              <div key={scanCount} aria-hidden="true" className="scan-highlight pointer-events-none absolute inset-0 rounded-t-xl">
                <span className="scan-highlight-badge absolute -top-3 left-3 flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white">
                  <CircleCheckIcon className="size-3.5" />Scanned
                </span>
              </div>
            )}
            <CardContent className="flex justify-center items-center px-4 py-8 relative h-full">
              <div className={`w-full flex items-center gap-4  ${expandedResult ? "items-stretch" : ""}`}>
                {scannedResult ? (
                  <>
                    {expandedResult ? (
                      <Textarea className="text-sm min-h-32" readOnly value={scannedResult} />
                    ) : (
                      <>
                        <p className="text-sm w-full truncate p-2 border rounded"> {scannedResult} </p>
                      </>
                    )}
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground py-2 text-center w-full">Scan a QR Code with your camera or from an image, the result will be displayed here</p>
                )}
                {scannedResult && (
                  <div className={`flex items-center gap-4 ${expandedResult ? "flex-col justify-around" : ""}`}>
                    {isSafeLink(scannedResult) && (
                      <Button size="icon" title="Open Link in New Tab" asChild>
                        <a href={scannedResult} target="_blank" rel="noreferrer noopener">
                          <ExternalLink className="h-4 w-4" />
                        </a>
                      </Button>
                    )}
                    <Button size="icon" title="Copy Text" onClick={copyText}>
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
                )}
              </div>
              {scannedResult && (
                <div className="absolute top-0 left-0 right-0 bottom-0 -translate-y-1/2 flex justify-center items-center h-0">
                  <Button size="sm" variant="secondary" className="backdrop-blur" title="Toggle Result Text Detail/Compact" onClick={() => setExpandedResult(!expandedResult)}>
                    {expandedResult ? "Hide" : "Show"} Detailed Result
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </CardContent>
      </Card >
      {isDragging && (
        <div className="pointer-events-none fixed inset-0 z-50 bg-background/80 p-4">
          <div className="flex h-full flex-col items-center justify-center gap-3 rounded-xl border-4 border-dashed border-primary text-center">
            <ImageDownIcon className="size-16" />
            <p className="font-semibold">Drop the QR image to scan it</p>
          </div>
        </div>
      )}
    </div >
  )
}