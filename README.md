 
# TaskFlow – Full-Stack Team Task Management Application

TaskFlow is a full-stack team task management application built using React, Node.js, Express and MongoDB. It allows administrators and team members to create, assign, manage and track tasks with secure authentication and in-app notifications.

## 1. Technology Stack

### Frontend
- React 19
- JavaScript (ES6+)
- Vite
- React Router DOM
- Context API and useReducer
- Axios
- Plain CSS
- Lucide React

### Backend
- Node.js 22+
- Express.js
- MongoDB Atlas
- Mongoose
- JSON Web Tokens (JWT)
- Bcrypt
- Nodemailer
- Express Validator
- Helmet
- Express Rate Limit
- SVG CAPTCHA

## 2. Project Structure

```text
TaskFlow/
│
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── assets/
│   │   ├── components/
│   │   ├── context/
│   │   ├── hooks/
│   │   ├── pages/
│   │   ├── routes/
│   │   ├── services/
│   │   ├── styles/
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── index.html
│   ├── vite.config.js
│   └── package.json
│
├── backend/
│   ├── server.js
│   ├── .env.example
│   └── package.json
│
├── .env.example
├── .gitignore
├── .nvmrc
├── TaskFlow.postman_collection.json
├── package.json
└── README.md
```

**Folder naming note:** This project uses `frontend/` and `backend/` instead of the assignment's example names `client/` and `server/`. The folders serve the same respective purposes.

## 3. Prerequisites

Make sure you have:

- Node.js 22 or later
- npm
- MongoDB Atlas account or a MongoDB connection
- Git
- Gmail account with an App Password (optional for development)

Check your Node.js version:

```bash
node -v
npm -v
```

## 4. Installation and Setup

### Step 1 – Clone the repository

```bash
git clone YOUR_GITHUB_REPOSITORY_URL
cd TaskFlow
```

### Step 2 – Configure environment variables

Create your backend environment file:

```bash
cp backend/.env.example backend/.env
```

Open `backend/.env` and configure the required values.

### Step 3 – Configure MongoDB

1. Create a MongoDB Atlas cluster.
2. Create a database user.
3. Configure network access.
4. Copy your MongoDB connection string.
5. Add it to `MONGO_URI` in `backend/.env`.

Use a database name such as `taskflow` in your connection string.

### Step 4 – Install backend dependencies

```bash
cd backend
npm install
```

### Step 5 – Install frontend dependencies

Open another terminal:

```bash
cd frontend
npm install
```

### Step 6 – Start the backend

From the backend directory:

```bash
npm run dev
```

The backend runs on:

```text
http://localhost:5000
```

### Step 7 – Start the frontend

From the frontend directory:

```bash
npm run dev
```

The frontend runs on:

```text
http://localhost:5173
```

Open the frontend URL in your browser.

## 5. Environment Variables

Configure these variables in `backend/.env`.

| Variable | Description |
|---|---|
| `PORT` | Backend server port |
| `NODE_ENV` | Application environment |
| `CLIENT_URL` | Allowed frontend origin |
| `MONGO_URI` | MongoDB connection string |
| `EMAIL_USER` | Gmail address for OTP delivery |
| `EMAIL_PASS` | Gmail App Password |
| `OTP_SECRET` | Secret used for OTP and CAPTCHA hashing |
| `ACCESS_TOKEN_SECRET` | Access JWT signing secret |
| `REFRESH_TOKEN_SECRET` | Refresh JWT signing secret |
| `ADMIN_NAME` | Initial administrator name |
| `ADMIN_EMAIL` | Initial administrator email |
| `ADMIN_PASSWORD` | Initial administrator password |

Generate strong random secrets using:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

**Security:** Never commit your actual `.env` file, Gmail App Password, MongoDB credentials or JWT secrets to GitHub.

## 6. Admin Account

TaskFlow supports automatic administrator account creation during the initial backend startup.

Configure these environment variables:

```env
ADMIN_NAME=TaskFlow Admin
ADMIN_EMAIL=your_admin_email@example.com
ADMIN_PASSWORD=Your_Strong_Admin_Password
```

The administrator account is created when the backend connects to MongoDB, provided no account with that configured email already exists.

Use the configured email and password to sign in.

**Administrator credentials for evaluation:**

- Email: The value configured in `ADMIN_EMAIL`
- Password: The value configured in `ADMIN_PASSWORD`

Share the actual evaluation credentials with the interviewer privately rather than publishing a real password in this repository.

## 7. Email OTP Configuration

TaskFlow uses Nodemailer with Gmail SMTP for email OTP delivery.

To configure email delivery:

1. Enable 2-Step Verification on your Google account.
2. Generate a Gmail App Password.
3. Set `EMAIL_USER` and `EMAIL_PASS` in `backend/.env`.

### Development fallback

If Gmail SMTP credentials are not configured in development mode, OTP codes are printed in the backend terminal.

This allows registration, email verification, login and password-reset flows to be tested without configuring an email service.

OTP configuration:
- Six-digit OTP.
- Five-minute expiration.
- Maximum three incorrect attempts.
- Single-use verification.
- Sixty-second resend cooldown.

## 8. Authentication and Security

TaskFlow implements:

- User registration with email verification.
- Server-side CAPTCHA validation.
- Password hashing using bcrypt.
- Two-step login with email OTP.
- JWT-based authentication.
- Role-based access control.
- Access token expiration of 15 minutes.
- Refresh token expiration of 7 days.
- HTTP-only refresh token cookies.
- Refresh token rotation.
- Refresh token reuse detection.
- Automatic session restoration after browser refresh.
- Logout and logout from all devices.
- Password reset through email OTP.

Access tokens are maintained in frontend memory rather than localStorage or sessionStorage.

## 9. Application Features

### Authentication
- User registration.
- Email OTP verification.
- CAPTCHA verification.
- Two-step login.
- Forgot password and password reset.
- Secure logout.

### Task Management
- Create tasks.
- View task details.
- Edit tasks.
- Delete tasks with confirmation.
- Assign tasks to team members.
- Search tasks.
- Filter by status and priority.
- Sort by due date and creation date.
- Server-side pagination.
- Overdue task highlighting.

### Role-Based Access

**Administrator**
- View all tasks.
- Create tasks and assign them to any user.
- Update and delete any task.
- View registered users.

**Member**
- View tasks assigned to them or created by them.
- Create tasks assigned to themselves.
- Update tasks they created.
- Update the status of tasks assigned to them.
- Delete tasks they created.

Permissions are enforced on the backend, not only through frontend UI restrictions.

### Dashboard
- Task statistics.
- Status-based task counts.
- Overdue task counts.

### Notifications
- In-app notifications when tasks are assigned.
- Unread notification count.
- Mark individual notifications as read.
- Mark all notifications as read.

### User Profile
- View profile details.
- Update name.
- Change password.
- Revoke other active sessions after password change.

## 10. API Documentation

A Postman collection is included:

```text
TaskFlow.postman_collection.json
```

To use it:

1. Open Postman.
2. Select Import.
3. Choose `TaskFlow.postman_collection.json`.
4. Configure the required environment variables.
5. Test the API endpoints.

The backend exposes REST API endpoints for authentication, users, tasks and notifications.

## 11. Requirements Implementation Status

### Completed
- User registration and email verification.
- CAPTCHA on authentication forms.
- Two-step login using email OTP.
- JWT access and refresh token authentication.
- Refresh token rotation and session restoration.
- Role-based authorization.
- Task creation, viewing, updating and deletion.
- Task assignment.
- Server-side pagination and search.
- Status and priority filters.
- Dashboard statistics.
- In-app notifications.
- User profile management.
- Password change and reset.
- Postman API collection.

### Requires External Configuration
- MongoDB Atlas connection.
- Gmail SMTP email delivery.
- Initial admin account credentials.

Development OTP console fallback is available when SMTP is not configured.

### Not Included
- Automated Jest/Supertest API test suite.
- React Testing Library component tests.
- Docker Compose.
- Swagger/OpenAPI interactive documentation.

## 12. Assumptions and Design Decisions

1. **Database:** MongoDB was selected because Mongoose provides schema validation, ObjectId references and aggregation capabilities.
2. **Frontend styling:** Plain CSS was used without Bootstrap or other UI frameworks.
3. **State management:** Context API with useReducer is used for global authentication state.
4. **Backend structure:** Backend functionality is organized inside `backend/server.js`.
5. **Authentication:** Access tokens remain in memory, while refresh tokens use HTTP-only cookies.
6. **Email delivery:** Gmail SMTP is used when configured; development mode supports console-based OTP delivery.
7. **Notifications:** Notifications are stored in MongoDB and retrieved through REST API endpoints.
8. **Authorization:** Backend role checks determine which operations users are allowed to perform.

---

## 13. Author

**TaskFlow – Full-Stack Development Assignment**

Built using React, Node.js, Express and MongoDB.
