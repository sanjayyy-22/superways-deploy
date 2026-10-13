import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  async function handleLogout() {
    await logout();
    navigate("/login");
  }

  return (
    <div>
      <header className="topbar">
        <div className="topbar-left">
          <span className="brand">superways-deploy</span>
          <nav>
            <NavLink to="/" end>Deployments</NavLink>
            <NavLink to="/profile">Profile</NavLink>
            <NavLink to="/repos">Add repository</NavLink>
            <NavLink to="/projects">Projects</NavLink>
          </nav>
        </div>
        <div className="topbar-right">
          {user && (
            <>
              <img className="avatar" src={user.avatar_url ?? ""} alt={user.login} />
              <span className="username">{user.login}</span>
              <button className="btn secondary" onClick={handleLogout}>Log out</button>
            </>
          )}
        </div>
      </header>
      <main className="app">
        <Outlet />
      </main>
    </div>
  );
}