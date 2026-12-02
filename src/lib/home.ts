export function homeForRole(role: string) {
  return role === "EMPLOYEE" ? "/my-space" : "/dashboard";
}
