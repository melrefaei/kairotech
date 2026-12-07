import { Pagination } from 'react-bootstrap';
import { Link } from 'react-router-dom';

const buildQuery = (category, sort) => {
  const params = new URLSearchParams();
  if (category && category !== 'All') params.set('category', category);
  if (sort && sort !== 'featured') params.set('sort', sort);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
};

const Paginate = ({
  pages,
  page,
  isAdmin = false,
  keyword = '',
  category = '',
  sort = '',
}) => {
  const query = isAdmin ? '' : buildQuery(category, sort);

  return (
    pages > 1 && (
      <Pagination>
        {[...Array(pages).keys()].map((x) => {
          const target = !isAdmin
            ? keyword
              ? `/search/${keyword}/page/${x + 1}${query}`
              : `/page/${x + 1}${query}`
            : `/admin/productlist/${x + 1}`;
          return (
            <Pagination.Item
              as={Link}
              key={x + 1}
              to={target}
              active={x + 1 === page}
            >
              {x + 1}
            </Pagination.Item>
          );
        })}
      </Pagination>
    )
  );
};

export default Paginate;
