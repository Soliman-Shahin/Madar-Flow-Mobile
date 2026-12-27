import { AbstractControl, ValidationErrors } from '@angular/forms';

/** The server's rules (BE `password-validation.service.ts`): a number, both cases and a symbol. */
export function passwordStrength(control: AbstractControl): ValidationErrors | null {
  const value = control.value || '';
  if (!value) return null;
  const errors: ValidationErrors = {};
  if (!/[0-9]/.test(value)) errors['missingNumber'] = true;
  if (!/[A-Z]/.test(value)) errors['missingUpper'] = true;
  if (!/[a-z]/.test(value)) errors['missingLower'] = true;
  if (!/[^A-Za-z0-9]/.test(value)) errors['missingSpecial'] = true;
  return Object.keys(errors).length ? errors : null;
}
