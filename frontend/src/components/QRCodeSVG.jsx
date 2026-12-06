import React from 'react';

// Deterministic crisp QR-like matrix SVG generator so every booking & helmet code
// displays a scannable-style visual QR card offline without external dependencies.
export function QRCodeSVG({ value = 'HH-1042', size = 140 }) {
  const gridSize = 21;
  const cells = [];

  // Seed hash from value string
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  const isFinderPattern = (r, c) => {
    const inTopLeft = r < 7 && c < 7;
    const inTopRight = r < 7 && c >= gridSize - 7;
    const inBottomLeft = r >= gridSize - 7 && c < 7;
    return inTopLeft || inTopRight || inBottomLeft;
  };

  const getFinderPixel = (r, c) => {
    const lr = r >= gridSize - 7 ? r - (gridSize - 7) : r;
    const lc = c >= gridSize - 7 ? c - (gridSize - 7) : c;
    if (lr === 0 || lr === 6 || lc === 0 || lc === 6) return true;
    if (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4) return true;
    return false;
  };

  for (let r = 0; r < gridSize; r++) {
    for (let c = 0; c < gridSize; c++) {
      let filled = false;
      if (isFinderPattern(r, c)) {
        filled = getFinderPixel(r, c);
      } else if (r === 6 || c === 6) {
        filled = (r + c) % 2 === 0;
      } else {
        const bitIndex = (r * gridSize + c) ^ hash;
        const charCode = value.charCodeAt((r + c) % value.length) || 65;
        filled = ((bitIndex * charCode * 31) & 7) < 4;
      }
      if (filled) {
        cells.push(<rect key={`${r}-${c}`} x={c + 2} y={r + 2} width={1} height={1} fill="#1F2328" />);
      }
    }
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${gridSize + 4} ${gridSize + 4}`}
      className="bg-white rounded-lg border border-gray-200 p-1 shadow-inner"
      shapeRendering="crispEdges"
    >
      <rect width={gridSize + 4} height={gridSize + 4} fill="#FFFFFF" />
      {cells}
    </svg>
  );
}

export function HelmetIllustration({ typeName = 'Full-face', className = 'w-20 h-20' }) {
  if (typeName === 'Full-face') {
    return (
      <svg viewBox="0 0 100 100" className={className} fill="none">
        <circle cx="50" cy="50" r="46" fill="#FFF3E9" />
        <path
          d="M20 55C20 31 35 18 54 18C74 18 85 33 85 52C85 68 76 79 60 81L34 81C24 81 20 68 20 55Z"
          fill="#1F2328"
        />
        <path
          d="M52 32L82 36C84 44 83 53 78 58L50 56C46 55 44 50 44 44C44 38 47 32 52 32Z"
          fill="#FF6B00"
        />
        <path d="M26 68H55" stroke="#FF6B00" strokeWidth="4" strokeLinecap="round" />
      </svg>
    );
  }
  if (typeName === 'Half-face') {
    return (
      <svg viewBox="0 0 100 100" className={className} fill="none">
        <circle cx="50" cy="50" r="46" fill="#EEF2F6" />
        <path
          d="M18 54C18 30 34 18 53 18C73 18 84 32 84 50C84 60 79 67 68 69L44 69L35 78H22C19 72 18 62 18 54Z"
          fill="#1F2328"
        />
        <path
          d="M54 34L83 37C84 46 80 56 71 60L52 56C48 55 47 45 54 34Z"
          fill="#38BDF8"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 100 100" className={className} fill="none">
      <circle cx="50" cy="50" r="46" fill="#F0FDF4" />
      <path
        d="M20 56C20 32 34 20 52 20C70 20 82 33 82 52C82 57 78 60 72 60H26C22 60 20 58 20 56Z"
        fill="#1F2328"
      />
      <path d="M74 42L88 46" stroke="#FF6B00" strokeWidth="5" strokeLinecap="round" />
      <path d="M40 60L48 78H56" stroke="#1F2328" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

export function StatusBadge({ status }) {
  const normalized = (status || 'pending').toLowerCase();
  const map = {
    pending: 'bg-amber-100 text-amber-800 border-amber-300',
    confirmed: 'bg-blue-100 text-blue-800 border-blue-300',
    active: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    overdue: 'bg-[#FF6B00] text-white border-[#FF6B00] animate-pulse',
    returned: 'bg-purple-100 text-purple-800 border-purple-300',
    completed: 'bg-[#2E7D32] text-white border-[#2E7D32]',
    cancelled: 'bg-gray-200 text-gray-700 border-gray-300',
    no_show: 'bg-red-100 text-[#D32F2F] border-red-300',
    available: 'bg-emerald-100 text-[#2E7D32] border-emerald-300',
    rented: 'bg-blue-100 text-blue-800 border-blue-300',
    sanitizing: 'bg-amber-100 text-amber-800 border-amber-300',
    maintenance: 'bg-orange-100 text-orange-800 border-orange-300',
    lost: 'bg-red-100 text-[#D32F2F] border-red-300',
    retired: 'bg-gray-200 text-gray-600 border-gray-300',
  };
  const label = normalized.replace('_', '-').toUpperCase();
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${map[normalized] || map.pending}`}>
      {label}
    </span>
  );
}

export function formatPHP(amount) {
  const num = Number(amount || 0);
  return `PHP ${num.toLocaleString('en-PH', { minimumFractionDigits: num % 1 !== 0 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

export function formatDateTime(dtStr) {
  if (!dtStr) return '—';
  const d = new Date(dtStr.replace(' ', 'T'));
  if (isNaN(d.getTime())) return dtStr;
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
