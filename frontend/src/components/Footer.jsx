import { Container } from 'react-bootstrap';
import { Link } from 'react-router-dom';

const Footer = () => {
  const year = new Date().getFullYear();

  return (
    <footer className='kt-footer'>
      <Container className='kt-container'>
        <div className='kt-footer-top'>
          <div>
            <div className='kt-footer-brand'>KairoTech</div>
            <p className='kt-footer-tagline'>
              Curated electronics, audio, and everyday desk gear. Fast delivery and transparent support.
            </p>
          </div>
          <nav className='kt-footer-links' aria-label='Footer navigation'>
            <Link to='/'>Shop</Link>
            <Link to='/cart'>Cart</Link>
            <Link to='/login'>Account</Link>
          </nav>
        </div>
        <div className='kt-footer-bottom'>
          <span>&copy; {year} KairoTech. All rights reserved.</span>
          <span>Built by Mohamed Elrefaei</span>
        </div>
      </Container>
    </footer>
  );
};

export default Footer;
