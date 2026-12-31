'use client';

// Language for the public booking pages (EN / ES). The English text is the key.
// Default: ?lang= in the URL, then the visitor's last choice, then the browser.
import { useSyncExternalStore } from 'react';

export type BookingLang = 'en' | 'es';

const ES: Record<string, string> = {
  'The customer scans it, picks the package and pays.': 'El cliente lo escanea, elige el paquete y paga.',
  'Availability': 'Disponibilidad',
  'Today': 'Hoy',
  'Fully booked': 'Sin horarios libres',
  'Your QR for customers': 'Tu QR para clientes',
  'The customer scans it, chooses and pays on their own phone.': 'El cliente lo escanea, elige y paga en su propio móvil.',
  'This link is not active. Ask the business for a new one.': 'Este enlace no está activo. Pide uno nuevo a la empresa.',
  'Choose Your Charter': 'Elige tu salida',
  'Choose a date': 'Elige una fecha',
  'Pick a day to see the available times.': 'Elige un día para ver los horarios disponibles.',
  'Change': 'Cambiar',
  'No booking options available for this listing.': 'No hay opciones de reserva para este barco.',
  'per person': 'por persona',
  'Guests': 'Personas',
  'Base': 'Base',
  'Base price': 'Precio base',
  'Additional guests': 'Personas adicionales',
  'Service fee': 'Cargo por servicio',
  'Booking fee': 'Cargo por reserva',
  'Tax': 'Impuestos',
  'Captain fee': 'Capitán',
  'Fuel (est.': 'Combustible (est.',
  'Total': 'Total',
  'Due now': 'A pagar ahora',
  'Balance due': 'Saldo pendiente',
  'Balance': 'Saldo',
  'Continue': 'Continuar',
  'Select Date & Time': 'Elige fecha y hora',
  'Back': 'Atrás',
  'Too many requests. Please slow down.': 'Demasiadas solicitudes. Espera un momento.',
  'Available Times': 'Horarios disponibles',
  'No available times for this date.': 'No hay horarios disponibles para esta fecha.',
  'seat': 'plaza',
  'seats': 'plazas',
  'Your Details': 'Tus datos',
  'Full Name *': 'Nombre completo *',
  'Email': 'Email',
  'Phone': 'Teléfono',
  'Notes (optional)': 'Notas (opcional)',
  'Special requests...': 'Peticiones especiales...',
  'Review & Confirm': 'Revisar y confirmar',
  'Charter': 'Salida',
  'Date': 'Fecha',
  'Time': 'Hora',
  'Name': 'Nombre',
  'No payment required — this is a request.': 'No se cobra nada: es una solicitud.',
  'No payment due at this time.': 'No hay nada que pagar ahora.',
  'A refundable security deposit of': 'Se retendrá en tu tarjeta una fianza reembolsable de',
  'will be held on your card and released after the charter if no damages occur.': 'que se libera después de la salida si no hay daños.',
  'Online payment is not available for this business yet. Your booking will be held as a request — they will contact you to arrange payment.':
    'El pago online todavía no está disponible para este negocio. Tu reserva quedará como solicitud y te contactarán para el pago.',
  'Processing...': 'Procesando...',
  'Submit Request': 'Enviar solicitud',
  'Pay & Reserve': 'Pagar y reservar',
  'Hold My Booking': 'Reservar',
  'Request Submitted!': '¡Solicitud enviada!',
  'Booking Held!': '¡Reserva hecha!',
  'We will review your request and get back to you soon.': 'Revisaremos tu solicitud y te contestaremos pronto.',
  'Booking Reference': 'Código de reserva',
  'Back to listings': 'Volver a los barcos',
  'Too many booking attempts. Please try again later.': 'Demasiados intentos. Inténtalo más tarde.',
  'Payment redirect failed. Please try again.': 'No se pudo abrir el pago. Inténtalo de nuevo.',
  'Payment setup failed. Please try again or contact the business.': 'No se pudo preparar el pago. Inténtalo de nuevo o contacta con el negocio.',
  'Visit site →': 'Ver web →',
  'Built': 'Construido en',
  'No charters available right now.': 'No hay salidas disponibles ahora mismo.',
  'No charters available right now': 'No hay salidas disponibles ahora mismo',
  'Check back soon.': 'Vuelve a mirar pronto.',
  'guests': 'personas',
  'From': 'Desde',
  'Book Now': 'Reservar',
  'Charter Your Perfect Day on the Water': 'Tu día perfecto en el mar',
  'Browse our fleet and book your next adventure in minutes.': 'Elige tu barco y reserva tu próxima aventura en minutos.',
  'Available Charters': 'Salidas disponibles',
  'All locations': 'Todas',
  'Location': 'Ubicación',
  'Business not found': 'Negocio no encontrado',
  "The page you're looking for doesn't exist.": 'La página que buscas no existe.',
  'Not found': 'No encontrado',
  'Listing not found': 'Barco no encontrado',
  'Failed to load': 'No se pudo cargar',
  'All Listings': 'Todos los barcos',
  'Amenities': 'Comodidades',
  'Up to': 'Hasta',
  'Processing Your Payment...': 'Procesando tu pago...',
  'Payment Successful!': '¡Pago completado!',
  'Please wait a moment while we confirm your booking.': 'Espera un momento mientras confirmamos tu reserva.',
  'Your booking has been confirmed. You will receive a confirmation email shortly.': 'Tu reserva está confirmada. Recibirás un email de confirmación en breve.',
  'Experience': 'Experiencia',
  'The business will contact you with any additional details about your booking.': 'El negocio te contactará con cualquier detalle adicional de tu reserva.',
  'You can safely close this page.': 'Ya puedes cerrar esta página.',
  'Payment Not Completed': 'Pago no completado',
  "Your payment was not completed. Don't worry — your booking is still held for now.": 'Tu pago no se completó. No te preocupes: tu reserva sigue apartada por ahora.',
  'Hold Expires In': 'La reserva caduca en',
  "Your booking hold has expired. You'll need to start a new booking to reserve this time slot.": 'Tu reserva apartada caducó. Tendrás que hacer una reserva nueva para ese horario.',
  'You can still complete your payment. Your booking is held until the timer expires.': 'Todavía puedes completar el pago. Tu reserva está apartada hasta que acabe el tiempo.',
  'Retry Payment': 'Reintentar pago',
  'Need help? Contact the business:': '¿Necesitas ayuda? Contacta con el negocio:',
  'Loading booking details...': 'Cargando la reserva...',
  'Instructions': 'Instrucciones',
  'Meeting Point': 'Punto de encuentro',
  'Cancellation Policy': 'Política de cancelación',
};

let current: BookingLang = 'en';
let initialised = false;
const listeners = new Set<() => void>();

function init() {
  if (initialised || typeof window === 'undefined') return;
  initialised = true;
  const fromUrl = new URLSearchParams(window.location.search).get('lang');
  let saved: string | null = null;
  try { saved = window.localStorage.getItem('operan_booking_lang'); } catch { /* storage blocked */ }
  const browser = (navigator.language || 'en').toLowerCase().startsWith('es') ? 'es' : 'en';
  const pick = fromUrl === 'es' || fromUrl === 'en' ? fromUrl : saved === 'es' || saved === 'en' ? saved : browser;
  current = pick as BookingLang;
}

export function setBookingLang(lang: BookingLang) {
  current = lang;
  try { window.localStorage.setItem('operan_booking_lang', lang); } catch { /* storage blocked */ }
  listeners.forEach(l => l());
}

export function useBookingLang(): BookingLang {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    () => { init(); return current; },
    () => 'en',
  );
}

export function T(text: string): string {
  return current === 'es' ? (ES[text] ?? text) : text;
}

export function bookingLocale(): string {
  return current === 'es' ? 'es-MX' : 'en-US';
}
