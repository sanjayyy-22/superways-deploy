import { Navigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";

export default function Login() {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (user) return <Navigate to="/" replace />;

  return (
    <div className="login-page">
      <div className="card login-card">
        <h1>superways-deploy</h1>
        <p>Push to GitHub. Get a live URL.</p>
        <a className="btn" href="/auth/github">Continue with GitHub</a>
      </div>
    </div>
  );
}