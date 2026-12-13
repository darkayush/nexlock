/* Demo data for the 3D models on the landing page and the empty vault pane.
   Nothing here is real; the demo password only feeds the strength glow. */

// Demo data only. The demo password is used to compute the strength glow; it is never drawn.
export const DEMO_CARD = {
  title: 'Everyday Visa',
  cardholder: 'Alex Morgan',
  number: '4242424242424242',
  expiration: '09/30',
  cvc: '123',
  revealNumber: false,
  revealCvc: false,
};
export const DEMO_LOGIN = {
  title: 'GitHub',
  url: 'https://github.com',
  username: 'alex@example.com',
  password: 'v9#Lq2!xTz7@Rk4pWm',
};
export const DEMO_NOTE = {
  title: 'Recovery codes',
  body: 'Backup codes for my main accounts.\n\nKeep these offline as well. Each code works once.\n\nServer SSH key passphrase is stored in the team vault.',
};

export const DEMO_FILE = {
  title: 'Passport scan',
  fileName: 'passport.pdf',
  size: 1843200,
  mimeType: 'application/pdf',
  sha256: '9f2c41d07ab3e8653c1d',
};

