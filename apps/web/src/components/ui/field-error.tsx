export function FieldError({ msg }: { msg?: string }) {
  return msg ? <p role="alert" className="mt-1 text-xs font-medium text-danger-600">{msg}</p> : null;
}
