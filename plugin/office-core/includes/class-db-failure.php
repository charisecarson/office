<?php
/**
 * Ошибка запроса внутри транзакции.
 *
 * @package Office\Core
 */

namespace Office\Core;

defined( 'ABSPATH' ) || exit;

/**
 * Бросается внутри транзакции, чтобы откатить её целиком.
 */
final class Db_Failure extends \RuntimeException {}
