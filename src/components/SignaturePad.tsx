import React, { useRef, useState, useEffect } from 'react';
import { PenTool, RotateCcw } from 'lucide-react';

interface SignaturePadProps {
  id?: string;
  value?: string; // Base64 png signature representation
  onChange: (base64Signature: string | undefined) => void;
  placeholder?: string;
  signeeName?: string;
  onSigneeNameChange?: (name: string) => void;
  signeePlaceholder?: string;
}

export default function SignaturePad({
  id,
  value,
  onChange,
  placeholder = 'Sign inside this box',
  signeeName = '',
  onSigneeNameChange,
  signeePlaceholder = 'Enter signer name...',
}: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasDrawn, setHasDrawn] = useState(!!value);

  // Initialize canvas context with clean scaling
  const getCanvasContext = () => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.strokeStyle = '#312e81'; // Deep indigo stroke
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    return ctx;
  };

  useEffect(() => {
    // If we have an initial value, draw it on the canvas
    const canvas = canvasRef.current;
    if (canvas && value && value.startsWith('data:image/')) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const img = document.createElement('img');
        img.onload = () => {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          setHasDrawn(true);
        };
        img.src = value;
      }
    }
  }, [value]);

  const getCoordinates = (e: any) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };

    const rect = canvas.getBoundingClientRect();
    
    // Check if it's touch or mouse event
    if ('touches' in e) {
      if (e.touches.length === 0) return { x: 0, y: 0 };
      return {
        x: e.touches[0].clientX - rect.left,
        y: e.touches[0].clientY - rect.top,
      };
    } else {
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
    }
  };

  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const ctx = getCanvasContext();
    if (!ctx) return;

    const { x, y } = getCoordinates(e.nativeEvent);
    ctx.beginPath();
    ctx.moveTo(x, y);
    setIsDrawing(true);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    e.preventDefault();
    const ctx = getCanvasContext();
    if (!ctx) return;

    const { x, y } = getCoordinates(e.nativeEvent);
    ctx.lineTo(x, y);
    ctx.stroke();
    setHasDrawn(true);
  };

  const stopDrawing = () => {
    if (!isDrawing) return;
    setIsDrawing(false);
    
    // Auto-save the canvas data url to state
    const canvas = canvasRef.current;
    if (canvas && hasDrawn) {
      const dataUrl = canvas.toDataURL('image/png');
      onChange(dataUrl);
    }
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        setHasDrawn(false);
        onChange(undefined);
      }
    }
  };

  return (
    <div className="space-y-3 p-4 bg-slate-50 border border-slate-200/80 rounded-2xl" id={id}>
      <div className="flex justify-between items-center">
        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
          <PenTool className="w-3.5 h-3.5 text-indigo-600" />
          <span>{placeholder}</span>
        </div>
        {hasDrawn && (
          <button
            type="button"
            onClick={clearCanvas}
            className="text-[10px] font-bold uppercase tracking-wider text-rose-600 hover:text-rose-800 transition flex items-center gap-1 cursor-pointer py-1 px-2 rounded-lg hover:bg-rose-50"
          >
            <RotateCcw className="w-3 h-3" /> Clear Signature
          </button>
        )}
      </div>

      <div className="relative border border-slate-200 bg-white rounded-xl overflow-hidden h-36">
        <canvas
          ref={canvasRef}
          width={400}
          height={144}
          onMouseDown={startDrawing}
          onMouseMove={draw}
          onMouseUp={stopDrawing}
          onMouseLeave={stopDrawing}
          onTouchStart={startDrawing}
          onTouchMove={draw}
          onTouchEnd={stopDrawing}
          className="absolute inset-0 w-full h-full cursor-crosshair touch-none"
        />
        {!hasDrawn && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none select-none text-slate-400 text-[11px] font-medium italic">
            ✏️ Draw your signature here using finger or mouse
          </div>
        )}
      </div>

      {onSigneeNameChange && (
        <div className="pt-1">
          <input
            type="text"
            value={signeeName}
            onChange={(e) => onSigneeNameChange(e.target.value)}
            placeholder={signeePlaceholder}
            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs font-semibold text-slate-700 transition"
            required={hasDrawn}
          />
        </div>
      )}
    </div>
  );
}
