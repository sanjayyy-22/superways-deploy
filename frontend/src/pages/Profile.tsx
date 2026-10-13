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
      <div className="card">
        <div className="card-header">Repository access</div>
        <div className="profile-body">
          {user.has_repo_access ? (
            <div>
              <span className="badge running">Granted</span>
              <div className="subtitle" style={{ marginTop: 8 }}>
                superways-deploy can list your repositories and manage webhooks on repos you add.
              </div>
            </div>
          ) : (
            <div>
              <span className="badge replaced">Not granted</span>
              <div className="subtitle" style={{ margin: "8px 0 12px" }}>
                Log in again to let superways-deploy list your repositories.
              </div>
              <a className="btn" href="/auth/github">Grant access</a>
            </div>
          )}
        </div>
      </div>
    </>
  );
}