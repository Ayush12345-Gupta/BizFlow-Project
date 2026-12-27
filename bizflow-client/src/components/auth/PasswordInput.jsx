import { Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { useState } from 'react';
import Input from '../common/Input.jsx';

function PasswordInput({ id, label = 'Password', ...props }) {
  const [isVisible, setIsVisible] = useState(false);

  return (
    <Input
      autoComplete={props.autoComplete || 'current-password'}
      id={id}
      label={label}
      leadingIcon={LockKeyhole}
      trailing={(
        <button
          aria-label={isVisible ? 'Hide password' : 'Show password'}
          aria-pressed={isVisible}
          className="password-toggle"
          onClick={() => setIsVisible((visible) => !visible)}
          type="button"
        >
          {isVisible ? <EyeOff aria-hidden="true" size={18} /> : <Eye aria-hidden="true" size={18} />}
        </button>
      )}
      type={isVisible ? 'text' : 'password'}
      {...props}
    />
  );
}

export default PasswordInput;
