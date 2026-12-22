export function maskPhone(phone?: string | null): string {
  if (!phone) return '03XX-XXX-XXXX';
  const cleaned = phone.replace(/\s+/g, '');
  if (cleaned.length >= 11) {
    // e.g. 03001234567 -> 0300-XXX-4567
    return `${cleaned.slice(0, 4)}-XXX-${cleaned.slice(-4)}`;
  }
  return '03XX-XXX-XXXX';
}

export function maskCnic(cnic?: string | null): string {
  if (!cnic) return 'XXXXX-XXXXXXX-X';
  const cleaned = cnic.replace(/\s+/g, '');
  if (cleaned.length >= 13) {
    // e.g. 1710112345671 -> 17101-XXXXXXX-1
    return `${cleaned.slice(0, 5)}-XXXXXXX-${cleaned.slice(-1)}`;
  }
  return 'XXXXX-XXXXXXX-X';
}
