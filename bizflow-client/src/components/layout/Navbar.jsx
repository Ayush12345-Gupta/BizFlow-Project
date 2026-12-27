import { Link } from 'react-router-dom';

function Navbar() {
  return (
    <header className="navbar">
      <Link className="brand" to="/">BizFlow</Link>
    </header>
  );
}

export default Navbar;
