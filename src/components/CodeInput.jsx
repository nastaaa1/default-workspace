import { useRef } from 'react';

/**
 * 6 отдельных полей для ввода кода.
 * Автопереход к следующему полю, backspace к предыдущему.
 */
export default function CodeInput({ value = '', onChange, disabled = false }) {
  const digits = value.padEnd(6, '').split('').slice(0, 6);
  const inputRefs = useRef(/** @type {HTMLInputElement[]} */ ([]));

  function handleChange(index, e) {
    const input = e.target;
    const val = input.value.replace(/\D/g, '');
    if (!val) return;

    const newDigits = [...digits];
    newDigits[index] = val;
    const newValue = newDigits.join('').slice(0, 6);
    onChange(newValue);

    // Автопереход к следующему полю
    if (val && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  }

  function handleKeyDown(index, e) {
    if (e.key === 'Backspace') {
      if (!digits[index] && index > 0) {
        inputRefs.current[index - 1]?.focus();
      }
    }
  }

  function handlePaste(e) {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    onChange(pasted);
    const focusIndex = Math.min(pasted.length, 5);
    inputRefs.current[focusIndex]?.focus();
  }

  return (
    <div className="code-input" onPaste={handlePaste}>
      {digits.map((digit, i) => (
        <input
          key={i}
          ref={(el) => (inputRefs.current[i] = el)}
          type="text"
          inputMode="numeric"
          maxLength={1}
          value={digit}
          placeholder="·"
          disabled={disabled}
          onChange={(e) => handleChange(i, e)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          className="code-input__digit"
          aria-label={`Цифра ${i + 1}`}
          autoFocus={i === 0}
        />
      ))}
    </div>
  );
}
