import { Container, Row, Col } from 'react-bootstrap';

const Footer = () => {
  const currentYear = new Date().getFullYear();

  return (
    <footer>
      <Container>
        <div className='footer-content'>
          <Row className='align-items-center'>
            <Col md={6}>
              <div className='footer-brand'>KairoTech</div>
              <div className='footer-tagline'>
                Tech, curated. Delivered fast.
              </div>
            </Col>
            <Col md={6} className='text-md-end footer-links mt-3 mt-md-0'>
              <a href='/'>Shop</a>
              <a href='/cart'>Cart</a>
              <a href='/login'>Account</a>
            </Col>
          </Row>
          <div className='footer-copy text-center'>
            &copy; {currentYear} KairoTech. All rights reserved. – Made by
            Moelrefaei
          </div>
        </div>
      </Container>
    </footer>
  );
};
export default Footer;
