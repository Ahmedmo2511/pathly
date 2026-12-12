export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly serverMessage: string,
  ) {
    super(String(status));
  }
}

export async function mutate(
  path: string,
  method: string,
  body: object,
  key?: string,
) {
  const response = await fetch("/api/v1/" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    let code = "error";
    let message = "";
    try {
      const json = (await response.json()) as {
        error?: { code?: string; message?: string };
      };
      code = json?.error?.code ?? code;
      message = json?.error?.message ?? message;
    } catch {
      /* non-json error */
    }
    throw new ApiError(response.status, code, message);
  }
  return (await response.json()).data;
}
