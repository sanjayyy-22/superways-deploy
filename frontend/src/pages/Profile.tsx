import { useAuth } from "../auth/AuthContext";

export default function Profile() {
  const { user } = useAuth();
  if (!user) return null;

  const since = new Date(user.created_at.replace(" ", "T") + "Z").toLocaleDateString();

  return (
    <>
      <div className="app-header">
        <div>
          <h1>Profile</h1>
          <div className="subtitle">Your account</div>
        </div>
      </div>
      <div className="card">
        <div className="card-header">GitHub account</div>
        <div className="profile-body">
          <img className="avatar-lg" src={user.avatar_url ?? ""} alt={user.login} />
          <div>
            <div className="profile-name">{user.name ?? user.login}</div>
            <div className="subtitle">@{user.login}</div>
            {user.email && <div className="subtitle">{user.email}</div>}
            <div className="subtitle">Member since {since}</div>
          </div>
        </div>
      </div>
    </>
  );
}