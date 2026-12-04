-- EmailJS was removed; account emails go through Resend (or Brevo). Drop any keys saved for it.
DELETE FROM app_settings WHERE key IN ('EMAILJS_SERVICE_ID', 'EMAILJS_TEMPLATE_ID', 'EMAILJS_PUBLIC_KEY', 'EMAILJS_PRIVATE_KEY');
