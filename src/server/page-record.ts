import "server-only";
import { notFound, redirect } from "next/navigation";
import { ServiceError } from "./services/errors";
export async function pageRecord<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof ServiceError && error.status === 404) notFound();
    if (error instanceof ServiceError && error.status === 403)
      redirect("/forbidden");
    throw error;
  }
}
