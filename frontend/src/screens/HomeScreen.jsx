import { Row, Col , Form, Button} from 'react-bootstrap';
import { useParams, useSearchParams } from 'react-router-dom';
import { useGetProductsQuery } from '../slices/productsApiSlice';
import { Link } from 'react-router-dom';
import Product from '../components/Product';
import Loader from '../components/Loader';
import Message from '../components/Message';
import Paginate from '../components/Paginate';
import ProductCarousel from '../components/ProductCarousel';
import Meta from '../components/Meta';

const HomeScreen = () => {
  const { pageNumber, keyword } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const category = searchParams.get('category') || '';
  const sort = searchParams.get('sort') || '';
  const updateFilter = (key, value) => { const next = new URLSearchParams(searchParams); if (value) { next.set(key, value); } else { next.delete(key); } setSearchParams(next); };
  const { data, isLoading, error } = useGetProductsQuery({
    keyword,
    pageNumber, category, sort
  });

  return (
    <>
      {!keyword ? (
        <ProductCarousel />
      ) : (
        <Link to='/' className='btn btn-light mb-4'>
          Go Back
        </Link>
      )}
      {isLoading ? (
        <Loader />
      ) : error ? (
        <Message variant='danger'>
          {error?.data?.message || error.error}
        </Message>
      ) : (
        <>
          <Meta />
          <div className='kt-trust-bar'><span>48-hour dispatch</span><span aria-hidden='true'><span className='kt-trust-sep' aria-hidden='true'>&bull;</span></span><span>14-day returns</span><span aria-hidden='true'><span className='kt-trust-sep' aria-hidden='true'>&bull;</span></span><span>1-year local warranty</span></div><div className='d-flex flex-wrap align-items-center justify-content-between gap-3 mb-4'><h1 className='section-heading mb-0'>{keyword ? `Results for "${keyword}"` : 'KairoTech Hardware & Desk Gear'}</h1><div className='d-flex flex-wrap align-items-center gap-2'><Button size='sm' variant={category === '' ? 'dark' : 'outline-secondary'} onClick={() => updateFilter('category', '')}>All</Button><Button size='sm' variant={category === 'Electronics' ? 'dark' : 'outline-secondary'} onClick={() => updateFilter('category', 'Electronics')}>Electronics</Button><Form.Select size='sm' aria-label='Sort products' style={{ width: 'auto' }} value={sort} onChange={(e) => updateFilter('sort', e.target.value)}><option value=''>Featured</option><option value='rating'>Top Rated</option><option value='price_asc'>Price: Low to High</option><option value='price_desc'>Price: High to Low</option></Form.Select></div></div>
          {data.products.length === 0 ? (
            <div className='kt-empty-state'>
              <p className='mb-1 fw-semibold'>No products found</p>
              <p className='mb-0 text-muted'>Try clearing your search keyword or switching category filters.</p>
              <Link to='/' className='btn btn-outline-secondary mt-3'>Reset filters</Link>
            </div>
          ) : (
            <Row className='g-4'>
            {data.products.map((product) => (
              <Col key={product._id} sm={12} md={6} lg={4} xl={4}>
                <Product product={product} />
              </Col>
            ))}
          </Row>
          )}
          <Paginate
            pages={data.pages}
            page={data.page}
            keyword={keyword ? keyword : ''}
            category={category}
            sort={sort}
          />
        </>
      )}
    </>
  );
};

export default HomeScreen;
