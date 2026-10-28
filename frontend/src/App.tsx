import { Routes, Route, Navigate } from "react-router-dom";
import Layout from "./components/Layout";
import ProtectedRoute from "./components/ProtectedRoute";
import Login from "./pages/Login";
import Deployments from "./pages/Deployments";
import Profile from "./pages/Profile";
import AddRepo from "./pages/AddRepo";
import Projects from "./pages/Projects";
import ProjectSettings from "./pages/ProjectSettings";
import ProjectBuilds from "./pages/ProjectBuilds";

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<ProtectedRoute />}>
        <Route element={<Layout />}>
          <Route path="/" element={<Deployments />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/repos" element={<AddRepo />} />
          <Route path="/projects" element={<Projects />} />
          <Route path="/projects/:id/settings" element={<ProjectSettings />} />
          <Route path="/projects/:id/builds" element={<ProjectBuilds />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}