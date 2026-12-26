# Spendy - Daily Expense Tracker

A simple and minimalistic Nuxt 4 application for tracking daily expenses like a digital wallet.

🚀 **Live demo:** https://spendy.alebocchicchio.com/

## Features

- 🔐 **Google Authentication** - Secure login with Google
- 💰 **Wallet Management** - Set and track your wallet balance
- 📊 **Expense Tracking** - Add expenses with categories
- 🏷️ **Category Management** - Create and manage custom categories
- 📈 **Analytics** - Monthly spending insights and daily budget calculations
- 🔍 **Search & Filter** - Find expenses by name or category
- 📱 **Responsive Design** - Works on desktop and mobile
- 🤖 **Claude (MCP)** - Let Claude read, add, edit and recategorise your expenses. It cannot delete anything

## Tech Stack

- **Framework**: Nuxt 4
- **UI**: Nuxt UI 4 and Tailwind CSS 4, through the shared [`@xploxe/layer`](https://github.com/XPLoXe/design-system) design system (navbar, footer, light/dark and cyberpunk modes)
- **Database**: Firebase Firestore
- **Authentication**: Firebase Auth
- **Language**: TypeScript

## Getting Started

### Prerequisites

- Node.js 24
- npm
- A GitHub classic token with the `read:packages` scope (to install `@xploxe/layer` from GitHub Packages)
- Firebase project

### Installation

1. Clone the repository
```bash
git clone <repository-url>
cd spendy
```

2. Install dependencies

   `.npmrc` reads the GitHub Packages token from the `GH_PACKAGES_TOKEN` environment variable. Set it once (never commit the token), then open a new terminal:
```bash
setx GH_PACKAGES_TOKEN <your-token>   # Windows; on macOS/Linux export it in your shell profile
npm install
```

3. Set up Firebase
   - Create a new Firebase project at [Firebase Console](https://console.firebase.google.com)
   - Enable Authentication with Google provider
   - Create a Firestore database
   - Get your Firebase configuration

4. Configure environment variables
```bash
cp env.example .env
```

Edit `.env` with your Firebase configuration:
```
FIREBASE_API_KEY=your_api_key_here
FIREBASE_AUTH_DOMAIN=your_project_id.firebaseapp.com
FIREBASE_PROJECT_ID=your_project_id
FIREBASE_STORAGE_BUCKET=your_project_id.appspot.com
FIREBASE_MESSAGING_SENDER_ID=your_sender_id
FIREBASE_APP_ID=your_app_id
```

5. Start the development server
```bash
npm run dev
```

Visit `http://localhost:3000` to see the application.

## Usage

1. **Sign in** with your Google account
2. **Set your wallet balance** by clicking "Edit" on the wallet card
3. **Create categories** for your expenses (food, transport, entertainment, etc.)
4. **Add expenses** with amount, description, and category
5. **Track your spending** with monthly analytics and daily budget calculations
6. **Search and filter** your expenses by name or category

## Project Structure

```
spendy/
├── assets/css/           # Global styles (category colour tokens)
├── components/           # Vue components
│   ├── AuthButton.vue
│   ├── WalletCard.vue
│   ├── CategoryManager.vue
│   ├── ExpenseForm.vue
│   └── ExpenseList.vue
├── composables/          # Vue composables
│   ├── useApiTokens.ts
│   ├── useAuth.ts
│   └── useFirestore.ts
├── layouts/default.vue   # Shared navbar/footer with the account menu
├── pages/index.vue       # Welcome screen and dashboard
├── plugins/              # Nuxt plugins
│   └── firebase.client.ts
├── server/               # MCP endpoint (/mcp) and token API (/api/tokens)
├── types/                # TypeScript types
│   └── index.ts
├── app.config.ts         # Design-system settings (site.appId)
└── app.vue              # App shell (UApp + layout)
```

## Features in Detail

### Wallet Management
- Set your initial wallet balance
- View current balance and remaining budget
- Track monthly spending
- Calculate daily budget based on remaining days

### Category System
- Create unlimited custom categories
- Color-coded categories for visual organization
- Easy category management with delete functionality

### Expense Tracking
- Add expenses with amount, description, and category
- Real-time balance updates
- Timestamp tracking for all expenses

### Analytics
- Monthly spending totals
- Daily budget calculations
- Remaining balance tracking
- Expense history with search and filtering

## Using Spendy from Claude (MCP)

Spendy serves an [MCP](https://modelcontextprotocol.io) endpoint at `/mcp`.

1. In Spendy, open the **Claude** tab, name a token and click **Create token**.
2. Copy the command it shows and run it in a terminal:
   ```bash
   claude mcp add --transport http spendy https://<your-domain>/mcp --header "Authorization: Bearer <token>"
   ```
3. Ask Claude things like "move my travel expenses out of Entertainment into a new Travel category".

Tools: `list_categories`, `search_expenses`, `get_spending_summary`, `get_wallet`,
`create_category`, `update_category`, `move_expenses`, `create_expense`,
`update_expense`. There is no delete tool. Updates and moves return the previous
values, so Claude can undo a change. The exception is moving an expense out of a
category you have since deleted: it cannot be moved back.

`get_wallet` counts the month in the time zone your browser had when you created
the token, so it matches the wallet card. If you move, create a new token.

Tokens are stored as SHA-256 hashes. Revoke one from the Claude tab and Claude
loses access straight away. The server needs `FIREBASE_SERVICE_ACCOUNT` (see
`env.example`).

## Testing on staging

The `staging` branch is served at https://spendy.staging.alebocchicchio.com. To
test there without a Google account, click **Login as tester** under the Google
button. It signs you in as `staging-test-user`, an ordinary user with its own data.
The button only exists on staging and localhost, where `TEST_LOGIN_SECRET` is set
(see `env.example`). Anyone who can open staging can use it, so keep Vercel's
deployment protection on.

## Development

### Available Scripts

- `npm run dev` - Start development server
- `npm run build` - Build for production
- `npm run preview` - Preview production build
- `npm run lint` - Run ESLint
- `npm run typecheck` - Type-check with vue-tsc
- `npm test` - Run the unit tests once
- `npm run test:watch` - Run the unit tests in watch mode
- `npm run test:coverage` - Run the unit tests with a coverage report

The unit tests also run automatically before every `git push` (via a Husky
`pre-push` hook), and the push is blocked if any of them fail.
